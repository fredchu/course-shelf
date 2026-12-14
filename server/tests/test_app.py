import json
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient


def progress(client, vid='first', position=50, length=1000, watched_at=200):
    return client.post(f'/api/progress/{vid}', json=dict(
        position=position, length=length, watched_at=watched_at))


def test_progress_last_write_wins(client):
    assert progress(client).json() == {'applied': True}
    assert progress(client, position=10, watched_at=100).json() == {'applied': False}
    assert progress(client, position=20).json() == {'applied': False}
    video = client.get('/api/videos/first').json()
    assert (video['position'], video['length'], video['watched_at']) == (50, 1000, 200)


def test_stamps_one_per_day(client):
    progress(client, watched_at=1_765_400_000)
    progress(client, watched_at=1_765_400_100)
    progress(client, watched_at=1_765_500_000)
    stamps = client.get('/api/videos/first').json()['stamps']
    assert len(stamps) == 2 and stamps == sorted(stamps)


def test_done_threshold(client):
    progress(client, position=970)
    assert client.get('/api/videos/first').json()['done'] is True
    progress(client, position=969, watched_at=201)
    assert client.get('/api/videos/first').json()['done'] is False
    progress(client, position=0, length=0, watched_at=202)
    assert client.get('/api/videos/first').json()['done'] is False


def test_home_resume(client):
    progress(client)
    progress(client, 'second', position=1000, watched_at=300)
    home = client.get('/api/home').json()
    assert home['ok'] and home['problem'] is None
    assert home['resume']['id'] == 'first'
    assert [v['id'] for v in home['continuing']] == ['first']
    assert home['courses'] == [dict(id='talks', title='講座', group='talks', rank=2, unit={'zh-TW': '場', 'en': 'talks'}, label=None,
                                    total=3, done=1, last_watched_at=300)]
    progress(client, position=15, watched_at=400)
    assert client.get('/api/home').json()['resume'] is None


def test_media_range(client):
    response = client.get('/api/media/first/video', headers={'Range': 'bytes=0-9'})
    assert response.status_code == 206
    assert response.content == bytes(range(10))
    assert response.headers['content-range'] == 'bytes 0-9/100'
    assert response.headers['content-type'] == 'video/mp4'
    assert client.get('/api/media/audio/video').headers['content-type'] == 'audio/mp4'


def test_unknown_video_404(client):
    for path in ['/api/media/nope/video', '/api/videos/nope', '/api/courses/nope', '/api/nope']:
        assert client.get(path).status_code == 404
    assert progress(client, 'nope').status_code == 404


def test_rescan_keeps_catalog_when_nas_missing(client, library):
    progress(client)
    library['shelf'].rename(library['shelf'].with_name('unmounted'))
    response = client.post('/api/rescan')
    assert response.status_code == 200
    home = client.get('/api/home').json()
    assert home['courses'][0]['total'] == 3
    assert home['ok'] is False and '無法讀取' in home['problem']
    assert home['resume']['position'] == 50
    library['shelf'].with_name('unmounted').rename(library['shelf'])
    client.post('/api/rescan')
    assert client.get('/api/home').json()['ok'] is True


def test_ampersand_title(client):
    assert client.get('/api/videos/first').json()['title'] == '同學Q&A 20260602'


def test_course_and_navigation(client):
    course = client.get('/api/courses/talks').json()
    assert course['course']['total'] == 3
    videos = course['chapters'][0]['videos']
    assert [v['id'] for v in videos] == ['first', 'second', 'audio']
    assert videos[0] == dict(id='first', kind='video', title='同學Q&A 20260602',
                            course='talks', course_title='講座', chapter=None, date=None,
                            has_sub=True, has_small=False, has_handout=False, has_sound=True,
                            position=0, length=0, watched_at=0, done=False,
                            stamps=[], fav=False, shelved_at=0.0, duration_hint=None,
                            download_bytes=108)
    assert client.get('/api/videos/first').json()['download_bytes'] == 108
    assert client.get('/api/videos/first').json()['prev'] is None
    assert client.get('/api/videos/first').json()['next'] == 'second'
    assert client.get('/api/videos/audio').json()['next'] is None


def test_optional_media(client):
    assert client.get('/api/media/first/sub.vtt').text == 'WEBVTT\n\n'
    for suffix in ['small', 'handout.pdf']:
        assert client.get(f'/api/media/first/{suffix}').status_code == 404
    assert client.get('/api/media/second/sub.vtt').status_code == 404


def test_sound_file(client):
    """手機背景播放用的純聲音檔：有就給，沒有就 404（前台改用整支影片）。"""
    response = client.get('/api/media/first/sound')
    assert response.status_code == 200 and response.content == b'sound'
    assert response.headers['content-type'].startswith('audio/mp4')
    assert client.get('/api/videos/second').json()['has_sound'] is False
    assert client.get('/api/media/second/sound').status_code == 404
    assert client.get('/api/videos/audio').json()['has_sound'] is False


def test_poster_is_cached(client, library, monkeypatch):
    calls = []

    def fake_run(args, **kwargs):
        from pathlib import Path
        calls.append(args)
        Path(args[-1]).write_bytes(b'jpeg fixture')

    monkeypatch.setattr('shelf.app.subprocess.run', fake_run)
    for _ in range(2):
        response = client.get('/api/media/first/poster.jpg')
        assert response.status_code == 200
        assert response.content == b'jpeg fixture'
    assert len(calls) == 1
    assert calls[0][calls[0].index('-ss') + 1] == '60'
    assert 'scale=640:-1' in calls[0]
    assert (library['state'] / 'posters' / 'first.jpg').is_file()
    audio = client.get('/api/media/audio/poster.jpg')
    assert audio.status_code == 200
    assert audio.headers['content-type'] == 'image/jpeg'
    assert audio.content.startswith(b'\xff\xd8')
    assert len(calls) == 1


def test_spa_cache_and_traversal(client, library):
    dist = library['dist']
    (dist / 'index.html').write_text('課架')
    (dist / 'sw.js').write_text('// worker')
    (dist / 'assets').mkdir()
    (dist / 'assets' / 'app.js').write_text('// app')
    for path in ['/', '/v/first', '/sw.js']:
        response = client.get(path)
        assert response.status_code == 200
        assert response.headers['cache-control'] == 'no-cache'
    assert 'immutable' in client.get('/assets/app.js').headers['cache-control']
    secret = dist.parent / 'secret.txt'
    secret.write_text('PRIVATE')
    assert 'PRIVATE' not in client.get('/%2e%2e/secret.txt').text


def test_restart_retains_catalog_and_progress(library):
    from shelf.app import create_app
    with TestClient(create_app()) as first:
        progress(first)
    library['shelf'].rename(library['shelf'].with_name('unmounted'))
    with TestClient(create_app()) as second:
        home = second.get('/api/home').json()
        assert home['ok'] is False
        assert home['courses'][0]['total'] == 3
        assert home['resume']['position'] == 50


def test_empty_startup(library):
    from shelf.app import create_app
    library['shelf'].rename(library['shelf'].with_name('unmounted'))
    with TestClient(create_app()) as client:
        home = client.get('/api/home').json()
        assert not home['ok'] and '無法讀取' in home['problem']
        assert home['courses'] == [] and home['resume'] is None


def test_background_rescan(library, monkeypatch):
    import importlib
    import time
    module = importlib.import_module('shelf.app')
    assert module.RESCAN_SECONDS == 600
    monkeypatch.setattr(module, 'RESCAN_SECONDS', 0.01)
    with TestClient(module.create_app()) as client:
        library['shelf'].rename(library['shelf'].with_name('unmounted'))
        deadline = time.monotonic() + 2
        while client.get('/api/home').json()['ok'] and time.monotonic() < deadline:
            time.sleep(0.01)
        assert client.get('/api/home').json()['ok'] is False
        assert client.get('/api/home').json()['courses'][0]['total'] == 3


def test_sat_media_and_cross_chapter_navigation(library):
    from shelf.app import create_app
    course = library['courses'] / 'sat-水彩'
    course.mkdir()
    (course / '章節清單.md').write_text('## CH0 前言\n- 0-1 開始｜00:01:00\n## CH1 主題\n- 1-1 主題｜00:02:00\n')
    for name in ['影片/0-1.mp4', '影片/1-1.mp4', '影片-小/0-1.mp4',
                 '字幕/0-1.zh.vtt', '講義/0-1 課程講義.pdf', '聲音/0-1.m4a']:
        path = course / name
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(b'fixture')
    with TestClient(create_app()) as client:
        chapters = client.get('/api/courses/sat-水彩').json()['chapters']
        vid = chapters[0]['videos'][0]['id']
        next_id = chapters[1]['videos'][0]['id']
        assert client.get(f'/api/videos/{vid}').json()['next'] == next_id
        assert client.get(f'/api/videos/{next_id}').json()['prev'] == vid
        assert client.get(f'/api/videos/{vid}').json()['has_sound'] is True
        assert client.get(f'/api/videos/{next_id}').json()['has_sound'] is False
        # 段落：sat 課放在 段落/<堂號>.json，只屬於那一堂
        (course / '段落').mkdir()
        (course / '段落' / '0-1.json').write_text(json.dumps([{'start': 0, 'title': '開場'}]), encoding='utf-8')
        assert client.get(f'/api/videos/{vid}').json()['parts'] == [{'start': 0, 'title': '開場'}]
        assert client.get(f'/api/videos/{next_id}').json()['parts'] == []
        for asset, mime in [('small', 'video/mp4'), ('sub.vtt', 'text/vtt'), ('handout.pdf', 'application/pdf'),
                            ('sound', 'audio/mp4')]:
            response = client.get(f'/api/media/{vid}/{asset}')
            assert response.status_code == 200 and response.content == b'fixture'
            assert response.headers['content-type'].startswith(mime)


def test_failed_poster_is_not_cached(client, library, monkeypatch):
    import subprocess
    from pathlib import Path

    def fail(args, **kwargs):
        Path(args[-1]).write_bytes(b'partial')
        raise subprocess.CalledProcessError(1, args)

    monkeypatch.setattr('shelf.app.subprocess.run', fail)
    assert client.get('/api/media/first/poster.jpg').status_code == 503
    assert list((library['state'] / 'posters').iterdir()) == []


def test_concurrent_progress(client):
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(lambda timestamp: progress(client, position=timestamp, watched_at=timestamp), range(1, 41)))
    assert client.get('/api/videos/first').json()['position'] == 40


@pytest.mark.parametrize('body', [
    {'position': -1, 'length': 10, 'watched_at': 1},
    {'position': 1, 'length': -1, 'watched_at': 1},
    {'position': 1, 'length': 10},
])
def test_invalid_progress(client, body):
    assert client.post('/api/progress/first', json=body).status_code == 422


def test_video_detail_carries_neighbors(client):
    """播放頁的上一堂／下一堂直接附在影片資料裡，前台不必再抓整門課。"""
    second = client.get('/api/videos/second').json()
    assert second['prev_video']['id'] == 'first' and second['prev_video']['title'] == '同學Q&A 20260602'
    assert second['next_video']['id'] == 'audio'
    first = client.get('/api/videos/first').json()
    assert first['prev_video'] is None and first['next_video']['id'] == 'second'


def test_media_head_and_cache_headers(client, library, monkeypatch):
    """存進手機前用 HEAD 問大小；封面、字幕可以快取一段時間。"""
    head = client.head('/api/media/first/video')
    assert head.status_code == 200 and int(head.headers['content-length']) > 0
    assert 'max-age=3600' in client.get('/api/media/first/sub.vtt').headers['cache-control']
    assert 'cache-control' not in client.get('/api/media/first/video').headers

    def fake_run(args, **kwargs):
        from pathlib import Path
        Path(args[-1]).write_bytes(b'jpeg fixture')

    monkeypatch.setattr('shelf.app.subprocess.run', fake_run)
    assert 'max-age=604800' in client.get('/api/media/first/poster.jpg').headers['cache-control']


def test_existing_poster_skips_lock(client, library):
    """封面已經存在就直接回，不排在別支正在產封面的鎖後面。"""
    (library['state'] / 'posters').mkdir(parents=True, exist_ok=True)
    (library['state'] / 'posters' / 'first.jpg').write_bytes(b'ready')
    lock = client.app.state.poster_lock
    lock.acquire()
    try:
        with ThreadPoolExecutor(1) as pool:
            future = pool.submit(client.get, '/api/media/first/poster.jpg')
            assert future.result(timeout=5).content == b'ready'
    finally:
        lock.release()


def test_precompressed_assets_and_icon_cache(client, library):
    dist = library['dist']
    (dist / 'index.html').write_text('課架')
    (dist / 'assets').mkdir()
    (dist / 'assets' / 'app.js').write_text('// app')
    import gzip
    brotli = pytest.importorskip('brotli')
    (dist / 'assets' / 'app.js.br').write_bytes(brotli.compress(b'// app'))
    (dist / 'assets' / 'app.js.gz').write_bytes(gzip.compress(b'// app'))
    (dist / 'icon.png').write_bytes(b'png')
    br = client.get('/assets/app.js', headers={'Accept-Encoding': 'gzip, br'})
    assert br.headers['content-encoding'] == 'br' and br.headers['vary'] == 'Accept-Encoding' and br.text == '// app'
    assert br.headers['content-type'].startswith('text/javascript') and 'immutable' in br.headers['cache-control']
    gz = client.get('/assets/app.js', headers={'Accept-Encoding': 'gzip'})
    assert gz.headers['content-encoding'] == 'gzip' and gz.text == '// app'
    plain = client.get('/assets/app.js', headers={'Accept-Encoding': 'identity'})
    assert 'content-encoding' not in plain.headers and plain.text == '// app'
    assert 'max-age=86400' in client.get('/icon.png').headers['cache-control']


def test_missing_asset_is_404_not_index(client, library):
    """不存在的程式檔回 404：回首頁的話，離線程式會把首頁當成程式檔永久存起來。"""
    (library['dist'] / 'index.html').write_text('課架')
    assert client.get('/assets/gone-123.js').status_code == 404
    assert client.get('/v/first').text == '課架'


def test_video_detail_carries_parts(client, library):
    """影片資料夾裡有 parts.json 就附上段落（照時間排、壞掉的條目略過）；沒有就是空的。檔案事後才放也讀得到。"""
    assert client.get('/api/videos/first').json()['parts'] == []
    (library['shelf'] / 'first' / 'parts.json').write_text(json.dumps([
        {'start': 300, 'title': '第二段', 'evidence': '原文'},
        {'start': 0, 'title': '開場'},
        {'start': -5, 'title': '壞的'}, {'title': '沒有時間'}, 'nope',
    ], ensure_ascii=False), encoding='utf-8')
    assert client.get('/api/videos/first').json()['parts'] == [
        {'start': 0, 'title': '開場'}, {'start': 300, 'title': '第二段'}]
    (library['shelf'] / 'second' / 'parts.json').write_text('{壞掉', encoding='utf-8')
    assert client.get('/api/videos/second').json()['parts'] == []


def test_fresh_and_favorites_on_home(client, library):
    """首頁「新上架」：第一次建表時已在架上的算舊的；之後新出現、還沒看的才列。收藏可加可移、跨重新整理保留。"""
    home = client.get('/api/home').json()
    assert home['fresh'] == [] and home['favorites'] == []
    folder = library['shelf'] / 'later'
    folder.mkdir()
    (folder / 'video.mp4').write_bytes(b'fixture')
    (folder / 'meta.json').write_text(json.dumps({
        'id': 'later', 'kind': 'video', 'title': '新來的', 'course': 'aa-other', 'course_title': '另一門', 'sort': [9],
    }, ensure_ascii=False), encoding='utf-8')
    client.post('/api/rescan')
    assert [v['id'] for v in client.get('/api/home').json()['fresh']] == ['later']
    # 同一天另一門課更晚上架：整門課排到前面，課內照順序
    import time as clock
    store = client.app.state.store
    with store._conn:
        store._conn.execute("UPDATE shelved SET at=? WHERE id='later'", (clock.time() - 60,))
        store._conn.execute("UPDATE shelved SET at=? WHERE id IN ('first','second')", (clock.time(),))
    assert [v['id'] for v in client.get('/api/home').json()['fresh']][:3] == ['first', 'second', 'later']
    with store._conn:
        store._conn.execute("UPDATE shelved SET at=0 WHERE id IN ('first','second')")
    client.post('/api/progress/later', json={'position': 30, 'length': 100, 'watched_at': 1000})
    assert client.get('/api/home').json()['fresh'] == []

    assert client.post('/api/favorites/second', json={'on': True}).json() == {'fav': True}
    client.post('/api/favorites/first', json={'on': True})
    assert [v['id'] for v in client.get('/api/home').json()['favorites']] == ['first', 'second']
    assert client.get('/api/videos/second').json()['fav'] is True
    client.post('/api/favorites/second', json={'on': False})
    assert [v['id'] for v in client.get('/api/home').json()['favorites']] == ['first']
    assert client.post('/api/favorites/nope', json={'on': True}).status_code == 404


def test_saved_catalog_restores_parts_path(library):
    """重開時先讀存起來的目錄：段落檔位置要還原成路徑，NAS 沒掛上也不能讓播放頁出錯。"""
    from fastapi.testclient import TestClient
    from shelf.app import create_app
    with TestClient(create_app()):
        pass
    from shelf.store import Store
    store = Store(library['state'])
    video = store.load_catalog().videos['first']
    assert video.parts is not None and video.parts.name == 'parts.json'
    store.close()


@pytest.mark.parametrize('unit', ['講', {'zh-TW': '講', 'en': 'talks', 'fr': 'conférences'}])
def test_config_file_overrides_groups_and_labels(library, tmp_path, monkeypatch, unit):
    """設定檔可以改分類、單位字與書標；沒寫的項目照預設。"""
    from fastapi.testclient import TestClient
    from shelf.app import create_app

    config = tmp_path / 'shelf.json'
    config.write_text(json.dumps({
        'labels': {},
        'groups': [{'id': 'talks', 'unit': unit, 'ids': ['talks']}, {'id': 'other', 'default': True}],
    }))
    monkeypatch.setenv('SHELF_CONFIG', str(config))
    with TestClient(create_app()) as client:
        [course] = client.get('/api/home').json()['courses']
    assert (course['group'], course['rank'], course['unit'], course['label']) == ('talks', 0, unit, None)


def test_bad_config_file_fails_at_start(library, tmp_path, monkeypatch):
    from shelf.app import create_app

    monkeypatch.setenv('SHELF_CONFIG', str(tmp_path / 'missing.json'))
    with pytest.raises(OSError):
        create_app()
    (tmp_path / 'typo.json').write_text(json.dumps({'lables': {}}))
    monkeypatch.setenv('SHELF_CONFIG', str(tmp_path / 'typo.json'))
    with pytest.raises(ValueError):
        create_app()


def test_cannot_read_files_outside_library(client, library):
    """編造路徑讀不到登記之外的檔案：影片代號只認目錄裡的，檔案種類只認固定名字。"""
    secret = library['state'].parent / 'secret.txt'
    secret.write_text('不能被讀到')
    attempts = [
        '/api/media/..%2Fsecret.txt/video', '/api/media/first/..%2F..%2Fsecret.txt',
        '/api/media/first/meta.json', '/api/media/first/%2e%2e', '/api/media/%2e%2e/video',
        '/api/media/first/poster.jpg%2F..%2F..%2Fsecret.txt',
        '/%2e%2e/secret.txt', '/..%2F..%2Fsecret.txt', '/assets/..%2F..%2F..%2Fsecret.txt',
    ]
    for url in attempts:
        res = client.get(url)
        assert '不能被讀到' not in res.text, url
        assert res.status_code in (404, 503) or res.headers['content-type'].startswith('text/html'), url


def test_bglog_append_and_tail(client, library):
    assert client.get('/api/bglog').text == ''
    assert client.post('/api/bglog', json={'lines': ['一 a', '二 b']}).json() == {'saved': 2}
    client.post('/api/bglog', json={'lines': ['三 c']})
    assert client.get('/api/bglog').text == '一 a\n二 b\n三 c\n'
    assert client.get('/api/bglog', params={'tail': 2}).text == '二 b\n三 c\n'
    assert (library['state'] / 'bglog.txt').exists()


def test_bglog_rejects_bad_input_and_keeps_newest(client):
    assert client.post('/api/bglog', json={'lines': 'x'}).status_code == 422
    assert client.post('/api/bglog', json={'lines': ['x' * 2001]}).status_code == 422
    assert client.post('/api/bglog', json={'lines': ['a\nb']}).json() == {'saved': 1}
    assert client.get('/api/bglog').text == 'a b\n'
    for start in range(0, 6000, 500):
        client.post('/api/bglog', json={'lines': [str(n) for n in range(start, start + 500)]})
    lines = client.get('/api/bglog', params={'tail': 10000}).text.splitlines()
    assert len(lines) == 5000 and lines[-1] == '5999'
