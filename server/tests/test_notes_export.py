import base64
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from pathlib import Path
import re
import shutil
import subprocess
import threading
from urllib.parse import quote
from zipfile import ZipFile

from fastapi.testclient import TestClient
import pytest

from shelf.app import create_app


def add_note(client, **changes):
    data = dict(id='note_001', video='first', course='talks', scope='time', at=0.5,
                part_title='段落', text='筆記', created_at=1000, updated_at=2000,
                deleted=False, video_title='快照影片', course_title='快照課程')
    data.update(changes)
    assert client.put('/api/notes/' + data['id'], json=data).status_code == 200
    return data


def seed_shot(client, library):
    add_note(client)
    folder = library['state'] / 'shots'
    folder.mkdir(exist_ok=True)
    (folder / 'note_001.jpg').write_bytes(b'jpeg-example')
    client.app.state.store.set_shot('note_001', 'ok', '')


def markdown(client, query='video=first'):
    response = client.get('/api/notes/export.zip?' + query)
    assert response.status_code == 200
    with ZipFile(BytesIO(response.content)) as archive:
        return archive.read('notes.md').decode()


def test_shot_ok(client, library):
    if shutil.which('ffmpeg') is None:
        pytest.skip('ffmpeg unavailable')
    subprocess.run(['ffmpeg', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10',
                    '-t', '2', '-pix_fmt', 'yuv420p',
                    str(library['shelf'] / 'first' / 'video.mp4')],
                   check=True, capture_output=True)
    add_note(client)
    assert client.post('/api/notes/note_001/shot').json() == {'shot': 'ok', 'shot_error': ''}
    response = client.get('/api/notes/shot/note_001.jpg')
    assert response.status_code == 200
    assert response.content.startswith(b'\xff\xd8')
    assert client.app.state.store.note('note_001')['shot'] == 'ok'
    assert not list((library['state'] / 'shots').glob('*.tmp.jpg'))
    add_note(client, id='note_far', at=10000)
    far = client.post('/api/notes/note_far/shot').json()
    assert far == {'shot': 'failed', 'shot_error': 'beyond_end'}


def test_shot_audio_fails(client):
    add_note(client, video='audio')
    assert client.post('/api/notes/note_001/shot').json() == {'shot': 'failed', 'shot_error': 'audio'}


@pytest.mark.parametrize('empty', [False, True])
def test_shot_beyond_end(client, monkeypatch, empty):
    add_note(client, at=10000)
    def run(command, **kwargs):
        assert command[:-1] == ['ffmpeg', '-y', '-ss', '10000.00', '-i',
                               str(client.app.state.catalog.videos['first'].file),
                               '-frames:v', '1', '-vf', 'scale=1280:-2']
        assert kwargs == dict(check=True, capture_output=True, timeout=60)
        if empty:
            from pathlib import Path
            Path(command[-1]).write_bytes(b'')
    monkeypatch.setattr('shelf.notes.subprocess.run', run)
    assert client.post('/api/notes/note_001/shot').json() == {'shot': 'failed', 'shot_error': 'beyond_end'}


@pytest.mark.parametrize('stderr', [
    b'Output file #0 does not contain any stream; received no packets\n',
    b'Nothing was written into output file',
    b'OUTPUT FILE IS EMPTY, nothing was encoded',
])
def test_shot_beyond_end_called_process_error(client, monkeypatch, stderr):
    add_note(client, at=10000)
    def run(*args, **kwargs):
        raise subprocess.CalledProcessError(234, 'ffmpeg', stderr=stderr)
    monkeypatch.setattr('shelf.notes.subprocess.run', run)
    assert client.post('/api/notes/note_001/shot').json() == {'shot': 'failed', 'shot_error': 'beyond_end'}


def test_shot_locks_per_note_concurrent(client, monkeypatch):
    add_note(client, id='note_001')
    add_note(client, id='note_002')
    barrier = threading.Barrier(2, timeout=3)
    def run(command, **kwargs):
        barrier.wait()
        Path(command[-1]).write_bytes(b'\xff\xd8jpeg')
    monkeypatch.setattr('shelf.notes.subprocess.run', run)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(client.post, '/api/notes/note_001/shot')
        second = pool.submit(client.post, '/api/notes/note_002/shot')
        assert first.result().json() == {'shot': 'ok', 'shot_error': ''}
        assert second.result().json() == {'shot': 'ok', 'shot_error': ''}
    assert client.app.state.shot_locks == {}


def test_shot_locks_not_created_for_missing_note(client):
    assert client.post('/api/notes/missing_001/shot').status_code == 404
    assert client.app.state.shot_locks == {}
    add_note(client, id='deleted_001', deleted=True)
    assert client.post('/api/notes/deleted_001/shot').status_code == 404
    assert client.app.state.shot_locks == {}


def test_shot_ffmpeg_semaphore_limits_concurrency(client, monkeypatch):
    for i in range(1, 4):
        add_note(client, id=f'note_00{i}')
    guard = threading.Lock()
    active = 0
    max_active = 0
    two_running = threading.Event()
    release = threading.Event()

    def run(command, **kwargs):
        nonlocal active, max_active
        with guard:
            active += 1
            max_active = max(max_active, active)
            if active == 2:
                two_running.set()
        release.wait(timeout=3)
        Path(command[-1]).write_bytes(b'\xff\xd8jpeg')
        with guard:
            active -= 1

    monkeypatch.setattr('shelf.notes.subprocess.run', run)
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = [pool.submit(client.post, f'/api/notes/note_00{i}/shot') for i in range(1, 4)]
        assert two_running.wait(timeout=3)
        release.set()
        for future in futures:
            assert future.result().json() == {'shot': 'ok', 'shot_error': ''}
    assert max_active == 2
    assert client.app.state.shot_locks == {}


def test_shot_409_when_note_changed_or_deleted_during_ffmpeg(client, monkeypatch):
    add_note(client, id='note_001', at=1.0)
    add_note(client, id='note_002', at=1.0)
    def move_during_ffmpeg(command, **kwargs):
        Path(command[-1]).write_bytes(b'\xff\xd8jpeg')
        client.app.state.store.put_note(dict(
            id='note_001', video='first', course='talks', scope='time', at=2.0,
            part_title='段落', text='筆記', created_at=1000, updated_at=3000,
            deleted=False, video_title='快照影片', course_title='快照課程'))
    monkeypatch.setattr('shelf.notes.subprocess.run', move_during_ffmpeg)
    assert client.post('/api/notes/note_001/shot').status_code == 409
    assert client.app.state.store.note('note_001')['shot'] == 'none'

    def delete_during_ffmpeg(command, **kwargs):
        Path(command[-1]).write_bytes(b'\xff\xd8jpeg')
        client.app.state.store.put_note(dict(
            id='note_002', video='first', course='talks', scope='time', at=1.0,
            part_title='段落', text='筆記', created_at=1000, updated_at=3000,
            deleted=True, video_title='快照影片', course_title='快照課程'))
    monkeypatch.setattr('shelf.notes.subprocess.run', delete_during_ffmpeg)
    assert client.post('/api/notes/note_002/shot').status_code == 409


@pytest.mark.parametrize('error', [OSError('missing'), subprocess.TimeoutExpired('ffmpeg', 60),
                                    subprocess.CalledProcessError(1, 'ffmpeg', stderr=b'invalid data')])
def test_shot_ffmpeg_error(client, monkeypatch, error):
    add_note(client)
    def run(*args, **kwargs):
        raise error
    monkeypatch.setattr('shelf.notes.subprocess.run', run)
    assert client.post('/api/notes/note_001/shot').json()['shot_error'] == 'ffmpeg'
    assert client.app.state.store.note('note_001')['shot'] == 'failed'


def test_shot_missing_video_and_note(client, library):
    assert client.post('/api/notes/absent_01/shot').status_code == 404
    add_note(client, video='missing')
    assert client.post('/api/notes/note_001/shot').json()['shot_error'] == 'no_video'
    add_note(client, id='note_002', deleted=True)
    assert client.post('/api/notes/note_002/shot').status_code == 404
    add_note(client, id='note_003')
    (library['shelf'] / 'first' / 'video.mp4').unlink()
    assert client.post('/api/notes/note_003/shot').json()['shot_error'] == 'no_video'
    assert client.get('/api/notes/shot/absent_01.jpg').status_code == 404
    assert client.get('/api/notes/shot/bad.id.jpg').status_code == 422


def test_export_zip_relative_images(client, library):
    seed_shot(client, library)
    add_note(client, id='note_002', text='', scope='part', at=61)
    client.app.state.store.set_shot('note_002', 'ok', '')  # missing image must not be linked
    response = client.get('/api/notes/export.zip?video=first')
    assert response.status_code == 200
    assert response.headers['content-disposition'] == (
        'attachment; filename="notes.zip"; '
        "filename*=UTF-8''" + quote('同學Q&A 20260602-備註.zip', safe='')
    )
    with ZipFile(BytesIO(response.content)) as archive:
        text = archive.read('notes.md').decode()
        refs = re.findall(r'!\[\]\((shots/[^)]+)\)', text)
        assert refs == ['shots/note_001.jpg']
        assert archive.read(refs[0]) == b'jpeg-example'
        assert '### 0:01:01 · 整段：段落' in text
        assert '（書籤）' in text


def test_export_html_inline_images(client, library):
    seed_shot(client, library)
    add_note(client, id='note_002', text='<script>alert("x")</script> & hello')
    response = client.get('/api/notes/export.html?video=first')
    assert response.status_code == 200
    assert response.headers['content-security-policy'] == "default-src 'none'; img-src data:; style-src 'unsafe-inline'"
    assert response.headers['content-disposition'] == (
        'inline; filename="notes.html"; '
        "filename*=UTF-8''" + quote('同學Q&A 20260602-備註.html', safe='')
    )
    text = response.text
    assert '<meta charset="utf-8">' in text and '@media print' in text
    assert 'data:image/jpeg;base64,' + base64.b64encode(b'jpeg-example').decode() in text
    assert '<script>' not in text
    assert '&lt;script&gt;' in text and '&amp; hello' in text


def test_export_subs_off_by_default(client, library):
    (library['shelf'] / 'first' / 'sub.vtt').write_text(
        'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n字幕原文\n\n'
        '00:02:00.000 --> 00:02:01.000\n遠處字幕\n', encoding='utf-8')
    add_note(client)
    assert '字幕原文' not in markdown(client)
    text = markdown(client, 'video=first&subs=1')
    assert '> [0:00:00] 字幕原文' in text and '遠處字幕' not in text
    assert '字幕原文' in client.get('/api/notes/export.html?video=first&subs=1').text


def test_export_course_orphans_last(client):
    add_note(client, id='note_001', video='missing', created_at=9000)
    add_note(client, id='note_002', video='second', created_at=8000)
    add_note(client, id='note_003', video='first', created_at=1000)
    add_note(client, id='note_004', video='missing', course='other', text='排除')
    text = markdown(client, 'course=talks')
    assert text.index('同學Q&A') < text.index('下一堂') < text.index('快照影片（找不到原影片）')
    assert '排除' not in text
    selected = next(c for c in client.app.state.catalog.courses if c.id == 'talks')
    selected.chapters = [('Custom order', ['second', 'first', 'audio'])]
    reordered = markdown(client, 'course=talks')
    assert reordered.index('下一堂') < reordered.index('同學Q&A') < reordered.index('找不到原影片')
    assert client.get('/api/notes/export.zip?course=unknown').status_code == 404
    add_note(client, id='note_005', video='gone', course='unknown')
    assert '找不到原影片' in markdown(client, 'course=unknown')


@pytest.mark.parametrize('extension', ['zip', 'html'])
def test_export_needs_video_or_course(client, extension):
    assert client.get('/api/notes/export.' + extension).status_code == 422
    assert client.get('/api/notes/export.' + extension + '?video=first&course=talks').status_code == 422


def test_export_card_opt_in(client):
    add_note(client)
    store = client.app.state.store
    store.put_card('first', '卡片', json.dumps(dict(segments=[
        dict(id='s1', title='第一題', questions=['為什麼？'])], exercises=[
        dict(id='e1', title='練習', body='<b>比較</b>兩張圖', questions=['怎麼做？'])])))
    store.put_answer('first', 's1', '我的回答', 1)
    store.put_grade('first', 's1', '<b>很好</b>', 2)
    assert '學習卡' not in markdown(client)
    text = markdown(client, 'video=first&card=1')
    for expected in ['#### 學習卡', '第一題', '為什麼？', '我的答案：我的回答',
                     '批改：<b>很好</b>', '練習', '<b>比較</b>兩張圖', '怎麼做？', '我的答案：（未作答）']:
        assert expected in text
    html = client.get('/api/notes/export.html?video=first&card=1').text
    assert '&lt;b&gt;很好&lt;/b&gt;' in html and '<b>很好</b>' not in html
    assert '&lt;b&gt;比較&lt;/b&gt;兩張圖' in html and '<b>比較</b>' not in html


def test_export_course_includes_moved_videos_in_catalog_order(library):
    for vid, title, number in [('other1', '搬家一', 1), ('other2', '搬家二', 2)]:
        folder = library['shelf'] / vid
        folder.mkdir()
        (folder / 'meta.json').write_text(json.dumps({
            'id': vid, 'kind': 'video', 'title': title, 'course': 'talks2',
            'course_title': '講座二', 'sort': [number], 'date': None, 'has_sub': False,
        }))
        (folder / 'video.mp4').write_bytes(b'x')
    with TestClient(create_app()) as client:
        add_note(client, id='note_001', video='missing', course='talks', video_title='孤兒片')
        add_note(client, id='note_002', video='other2', course='talks')
        add_note(client, id='note_003', video='other1', course='talks')
        add_note(client, id='note_004', video='first', course='talks')
        text = markdown(client, 'course=talks')
        assert text.index('同學Q&A') < text.index('搬家一') < text.index('搬家二') < text.index('孤兒片（找不到原影片）')


def test_export_card_stale_answers_and_older_grade(client):
    add_note(client)
    store = client.app.state.store
    store.put_card('first', '卡片', json.dumps(dict(segments=[
        dict(id='s1', title='第一題', questions=['為什麼？'])], exercises=[])))
    store.put_answer('first', 's1', '舊答', 1000)
    store.put_grade('first', 's1', '舊批改', 2000)
    store.put_answer('first', 's1', '最新回答', 3000)
    store.put_answer('first', 'old_q', '已移除題的回答', 1000)
    store.put_grade('first', 'old_q', '已移除題的批改', 1500)
    text = markdown(client, 'video=first&card=1')
    assert '（批改早於最新答案）' in text
    assert '已不在新版卡' in text
    assert text.index('第一題') < text.index('已不在新版卡')
    assert 'old_q' in text and '已移除題的回答' in text and '已移除題的批改' in text
    html = client.get('/api/notes/export.html?video=first&card=1').text
    assert '（批改早於最新答案）' in html
    assert '已不在新版卡' in html
    assert 'old_q' in html and '已移除題的回答' in html and '已移除題的批改' in html


@pytest.mark.parametrize('extension', ['zip', 'html'])
def test_export_all_notes(client, extension):
    add_note(client)
    add_note(client, id='note_009', video='gone', course='unknown', text='別門課')
    response = client.get('/api/notes/export.' + extension + '?all=1')
    assert response.status_code == 200
    assert '%E5%85%A8%E9%83%A8%E5%82%99%E8%A8%BB' in response.headers['content-disposition']  # 全部備註
    body = markdown(client, 'all=1')
    assert '筆記' in body and '別門課' in body
    assert client.get('/api/notes/export.' + extension + '?all=1&video=first').status_code == 422
