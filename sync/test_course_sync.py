import subprocess
import time
import hashlib
import json
import os
from datetime import datetime
from pathlib import Path

import pytest

import course_sync as cs

NOW = datetime(2026, 12, 11, 12).timestamp()


class rules:
    """虛構的私人檔名規則（實際用法是 --rules 載入一個 Python 檔）。"""
    EXCLUDE = ('private-', 'tmp_yt')

    @staticmethod
    def classify(name, fallback):
        if name.startswith('Piano-'):
            lesson = int(name.split('-')[1])
            return ('piano', '鋼琴課', [lesson], f'第 {lesson} 課' if lesson else None, fallback.isoformat())
        return None
OLD = datetime(2026, 12, 3, 12).timestamp()


def make(root, name, content='', mtime=OLD):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding='utf-8')
    os.utime(path, (mtime, mtime))
    return path


def test_picks_final_fixed_over_final(tmp_path):
    make(tmp_path, 'X_2c_final.srt')
    fixed = make(tmp_path, 'X_2c_final_fixed.srt')
    assert cs.pick_subtitle(tmp_path, 'X') == fixed


def test_vtt_fallback(tmp_path):
    sub = make(tmp_path, 'X [1000000001].zh.vtt')
    assert cs.pick_subtitle(tmp_path, 'X [1000000001]') == sub


def test_subtitle_priority_and_exact_prefix(tmp_path):
    names = ['X_2c_final_fixed.srt', 'X_2c_final.srt', 'X.srt',
             'X.zh-TW.vtt', 'X.zh.vtt', 'X.vtt']
    for name in names + ['XX_2c_final.srt', 'X_ko.srt', 'X_vibevoice.srt']:
        make(tmp_path, name)
    for name in names:
        assert cs.pick_subtitle(tmp_path, 'X').name == name
        (tmp_path / name).unlink()
    assert cs.pick_subtitle(tmp_path, 'X') is None


def test_two_videos_in_one_folder(tmp_path):
    folder = '2026-全球經濟展望-財經M平方'
    for stem in ['2604 產業趨勢特輯 [1000000001]', '2609 講座 v2 [1000000002]']:
        make(tmp_path, f'{folder}/{stem}.mkv')
        make(tmp_path, f'{folder}/{stem}.zh.vtt')
    entries = cs.plan_entries(tmp_path, NOW)
    assert {e.id for e in entries} == {'1000000001', '1000000002'}
    assert {e.date for e in entries} == {'2026-04-01', '2026-09-01'}
    assert len({e.title for e in entries}) == 2
    assert all(e.has_sub for e in entries)


def test_dedupe_same_bracket_id(tmp_path):
    for folder, age in [('攝影講座-4月-07', OLD), ('攝影講座-4月-07-重跑', OLD + 60)]:
        make(tmp_path, f'{folder}/X [abc].mkv')
        make(tmp_path, f'{folder}/X [abc]_2c_final.srt', mtime=age)
    entries = cs.plan_entries(tmp_path, NOW)
    assert len(entries) == 1
    assert entries[0].source_dir.endswith('-重跑')


def test_prefers_video_over_audio(tmp_path):
    make(tmp_path, 'talk/X.mp4')
    make(tmp_path, 'talk/X.m4a')
    entries = cs.plan_entries(tmp_path, NOW)
    assert len(entries) == 1
    assert entries[0].kind == 'video'


def test_excludes(tmp_path):
    for name in ['_batch_tools/X.mp4', 'tmp_yt/X.mp4', 'test_2min.m4a',
                 'test_folder/X.mp4', 'private-any/X.mp4', 'talk/X_sub.mkv',
                 'talk/Y_sub.mp4', 'empty/readme.txt', 'talk/test_clip.m4a']:
        make(tmp_path, name)
    assert cs.plan_entries(tmp_path, NOW, rules) == []
    # 沒帶規則檔時只排除通用的 _ 與 test_ 開頭
    assert sorted(e.source_dir.rsplit('/', 1)[-1] for e in cs.plan_entries(tmp_path, NOW)) == ['private-any', 'tmp_yt']


def test_skips_recently_modified(tmp_path, monkeypatch):
    make(tmp_path, 'waiting/X.mp4', mtime=NOW - 599)
    assert cs.plan_entries(tmp_path, NOW) == []
    monkeypatch.setattr(cs.time, 'time', lambda: NOW)
    report = cs.sync(tmp_path, tmp_path / 'missing', False, True)
    assert 'waiting' in report.waiting


def test_recent_subtitle_waits_too(tmp_path):
    make(tmp_path, 'talk/X.mp4')
    make(tmp_path, 'talk/X.srt', mtime=NOW - 10)
    assert cs.plan_entries(tmp_path, NOW) == []


def test_id_without_bracket(tmp_path):
    name = '同學Q&A 20260602'
    make(tmp_path, f'{name}/{name}.mp4')
    expected = 'h-' + hashlib.sha1(f'{name}/{name}'.encode()).hexdigest()[:12]
    assert cs.plan_entries(tmp_path, NOW)[0].id == expected
    assert cs.plan_entries(tmp_path, NOW)[0].id == expected


def test_classify_with_rules():
    # 沒帶規則檔就走通用規則，當講座
    assert cs.classify('Piano-3', OLD)[0] == 'talks'
    assert cs.classify('Piano-3', OLD, rules)[:4] == ('piano', '鋼琴課', [3], '第 3 課')
    # 規則檔標題給 None：沿用原本的資料夾名
    assert cs.classify('Piano-0', OLD, rules)[3] == 'Piano-0'
    # 規則檔不認得的名字照通用規則
    assert cs.classify('20261117-talk', OLD, rules)[:2] == ('talks', '講座')


def test_classify_talk_dates():
    assert cs.classify('20261117-破不破底很重要嗎', OLD)[4] == '2026-11-17'
    assert cs.classify('2603-月會-年度展望', OLD)[4] == '2026-03-01'
    assert cs.classify('小明-20261015-秋季分享', OLD)[4] == '2026-10-15'
    assert cs.classify('no date', OLD)[4] == '2026-12-03'
    assert cs.classify('20261117-talk', OLD)[2] == [-datetime(2026, 11, 17).date().toordinal()]


def test_numbered_courses_require_two_folders(tmp_path):
    for name in ['讀書會紀錄-1', '讀書會紀錄-2', '孤立-1']:
        make(tmp_path, f'{name}/X.mp4')
    entries = cs.plan_entries(tmp_path, NOW)
    grouped = [e for e in entries if e.course == '讀書會紀錄']
    assert sorted(e.sort for e in grouped) == [[1], [2]]
    assert all(e.course_title == '讀書會紀錄' for e in grouped)
    assert next(e for e in entries if '孤立' in e.source_dir).course == 'talks'


def test_srt_to_vtt():
    vtt = cs.srt_to_vtt('1\n00:00:01,000 --> 00:00:02,500\n嗨\n')
    assert vtt.startswith('WEBVTT\n\n')
    assert '00:00:01.000 --> 00:00:02.500' in vtt
    assert cs.srt_to_vtt('\ufeff1\r\n00:00:01,000 --> 00:00:02,500\r\n嗨,你好\r\n').endswith('嗨,你好\n')


@pytest.fixture
def fake_remux(monkeypatch):
    calls = []

    def remux(source, target, hevc=False):
        calls.append((source, target, hevc))
        target.write_bytes(b'fake media')

    monkeypatch.setattr(cs, '_remux', remux)

    def extract(video, target):
        calls.append(('sound', video))
        target.write_bytes(b'fake sound')

    monkeypatch.setattr(cs, '_extract_sound', extract)
    monkeypatch.setattr(cs, 'probe_duration', lambda media: 3600.5)
    monkeypatch.setattr(cs.time, 'time', lambda: NOW)
    return calls


def test_sync_idempotent(tmp_path, fake_remux):
    src, dest = tmp_path / 'src', tmp_path / 'dest'
    dest.mkdir()
    make(src, 'talk/X.mp4')
    make(src, 'talk/X.srt', '1\n00:00:01,000 --> 00:00:02,500\n嗨\n')
    make(src, 'audio/Y.m4a')
    assert cs.sync(src, dest, False, False).done == 2
    report = cs.sync(src, dest, False, False)
    assert report.done == 0
    assert report.unchanged == 2
    assert len([c for c in fake_remux if c[0] != 'sound']) == 2
    for entry in cs.plan_entries(src, NOW):
        output = dest / entry.id
        meta = json.loads((output / 'meta.json').read_text())
        assert set(meta) == {'id', 'kind', 'title', 'course', 'course_title', 'sort',
                             'date', 'source_dir', 'source_mtime', 'source_size', 'has_sub', 'subtitle_mtime', 'duration'}
        assert meta['duration'] == 3600.5
        assert isinstance(meta['source_mtime'], float)
        assert isinstance(meta['source_size'], int)
        assert isinstance(meta['has_sub'], bool)
        assert (output / ('video.mp4' if entry.kind == 'video' else 'audio.m4a')).is_file()
        if entry.has_sub:
            assert (output / 'sub.vtt').read_text().startswith('WEBVTT\n\n')


def test_unchanged_output_gets_missing_duration(tmp_path, fake_remux):
    src, dest = tmp_path / 'src', tmp_path / 'dest'
    dest.mkdir()
    make(src, 'talk/X.mp4')
    cs.sync(src, dest, False, False)
    meta_path = next(dest.iterdir()) / 'meta.json'
    meta = json.loads(meta_path.read_text())
    del meta['duration']
    meta_path.write_text(json.dumps(meta))
    report = cs.sync(src, dest, False, False)
    assert report.unchanged == 1 and len([c for c in fake_remux if c[0] != 'sound']) == 1
    assert json.loads(meta_path.read_text())['duration'] == 3600.5


def test_permission_denied_stops_whole_run(tmp_path, fake_remux, monkeypatch):
    src, dest = tmp_path / 'src', tmp_path / 'dest'
    dest.mkdir()
    make(src, 'talk/X.mp4')
    make(src, 'talk/Y.mp4')
    cs.sync(src, dest, False, False)
    calls = len(fake_remux)
    real_read = Path.read_text

    def denied(self, *args, **kwargs):
        if self.name == 'meta.json':
            raise PermissionError(1, 'Operation not permitted', str(self))
        return real_read(self, *args, **kwargs)

    monkeypatch.setattr(Path, 'read_text', denied)
    report = cs.sync(src, dest, False, False)
    assert len(fake_remux) == calls
    assert report.done == 0 and len(report.failed) == 1
    assert '整批停下' in report.failed[0]


def test_subtitle_updates_and_removal(tmp_path, fake_remux):
    src, dest = tmp_path / 'src', tmp_path / 'dest'
    dest.mkdir()
    make(src, 'talk/X.webm')
    cs.sync(src, dest, False, False)
    sub = make(src, 'talk/X.zh.vtt', 'WEBVTT\n\nhello\n')
    assert cs.sync(src, dest, False, False).done == 1
    output = next(dest.iterdir())
    assert (output / 'sub.vtt').read_text() == 'WEBVTT\n\nhello\n'
    make(src, 'talk/X.zh.vtt', 'WEBVTT\n\nupdated\n', OLD + 10)
    assert cs.sync(src, dest, False, False).done == 1
    sub.unlink()
    assert cs.sync(src, dest, False, False).done == 1
    assert not (output / 'sub.vtt').exists()
    assert not json.loads((output / 'meta.json').read_text())['has_sub']


def test_media_changes_and_missing_output(tmp_path, fake_remux):
    src, dest = tmp_path / 'src', tmp_path / 'dest'
    dest.mkdir()
    media = make(src, 'talk/X.mp4')
    cs.sync(src, dest, False, False)
    make(src, 'talk/X.mp4', 'size changed')
    assert cs.sync(src, dest, False, False).done == 1
    os.utime(media, (OLD + 1, OLD + 1))
    assert cs.sync(src, dest, False, False).done == 1
    next(dest.glob('*/video.mp4')).unlink()
    assert cs.sync(src, dest, False, False).done == 1


def test_dry_run_no_writes(tmp_path, fake_remux, capsys):
    src, dest = tmp_path / 'src', tmp_path / 'missing'
    make(src, 'talk/X.mp4')
    make(src, '_excluded/X.mp4')
    make(src, 'waiting/Y.mp4', mtime=NOW)
    cs.sync(src, dest, False, True)
    text = capsys.readouterr().out
    entry = cs.plan_entries(src, NOW)[0]
    assert all(str(value) in text for value in [entry.id, entry.course, entry.title])
    assert 'has_sub=False' in text
    assert '_excluded' in text and 'waiting' in text
    assert '總計' in text
    assert not dest.exists()
    assert fake_remux == []


def test_missing_or_unwritable_dest_is_quiet_skip(tmp_path, fake_remux, monkeypatch, capsys):
    src = tmp_path / 'src'
    make(src, 'talk/X.mp4')
    dest = tmp_path / 'missing'
    assert cs.main(['--src', str(src), '--dest', str(dest)]) == 0
    assert len(capsys.readouterr().out.splitlines()) == 1
    assert not dest.exists()
    dest.mkdir()
    monkeypatch.setattr(cs.os, 'access', lambda *args: False)
    assert cs.main(['--src', str(src), '--dest', str(dest)]) == 0
    assert len(capsys.readouterr().out.splitlines()) == 1
    assert fake_remux == []


def test_remux_failure_keeps_previous_output(tmp_path, fake_remux, monkeypatch):
    src, dest = tmp_path / 'src', tmp_path / 'dest'
    dest.mkdir()
    make(src, 'talk/X.mp4')
    cs.sync(src, dest, False, False)
    output = next(dest.iterdir())
    before = (output / 'meta.json').read_bytes()
    make(src, 'talk/X.mp4', 'changed')

    def fail(source, target, hevc=False):
        target.write_bytes(b'partial')
        raise RuntimeError('remux failed')

    monkeypatch.setattr(cs, '_remux', fail)
    with pytest.raises(RuntimeError, match='remux failed'):
        cs.sync(src, dest, False, False)
    assert (output / 'meta.json').read_bytes() == before
    assert (output / 'video.mp4').read_bytes() == b'fake media'
    assert sorted(p.name for p in output.iterdir()) == ['meta.json', 'sound.m4a', 'video.mp4']
    assert (output / 'sound.m4a').read_bytes() == b'fake sound'


@pytest.mark.parametrize('codec,hevc,expected', [
    ('aac', False, ['-c:v', 'copy', '-c:a', 'copy']),
    ('opus', False, ['-c:v', 'copy', '-c:a', 'aac']),
    ('aac', True, ['-c:v', 'libx265', '-crf', '28', '-tag:v', 'hvc1']),
])
def test_remux_commands(tmp_path, monkeypatch, codec, hevc, expected):
    commands = []

    def run(command, **kwargs):
        commands.append(command)
        stream = 'h264' if 'v:0' in command else codec
        return type('Result', (), {'stdout': stream + '\n'})()

    monkeypatch.setattr(cs.subprocess, 'run', run)
    cs._remux(tmp_path / 'X.webm', tmp_path / 'video.mp4', hevc)
    command = commands[-1]
    assert command[0] == 'ffmpeg' and '-y' in command
    for i in range(0, len(expected), 2):
        assert command[command.index(expected[i]) + 1] == expected[i + 1]
    assert command[command.index('-movflags') + 1] == '+faststart'
    assert '0:v:0' in command and '0:a:0' in command


def test_audio_remux_command(tmp_path, monkeypatch):
    commands = []
    monkeypatch.setattr(cs.subprocess, 'run', lambda command, **kw: commands.append(command))
    cs._remux(tmp_path / 'X.m4a', tmp_path / 'audio.m4a', True)
    assert len(commands) == 1
    assert commands[0][commands[0].index('-c:a') + 1] == 'copy'
    assert '-c:v' not in commands[0]


def test_loose_subtitle_when_single_video(tmp_path):
    folder = tmp_path / '2Q2026-季度回顧'
    folder.mkdir()
    (folder / '2Q2026 季度回顧 [AbCdEfGhIjK].webm').write_bytes(b'v')
    (folder / '2Q2026-季度回顧_2c_final.srt').write_text('1\n00:00:01,000 --> 00:00:02,000\n嗨\n', encoding='utf-8')
    (folder / '2Q2026-季度回顧_2c_reviewed.srt').write_text('x', encoding='utf-8')
    [e] = cs.plan_entries(tmp_path, now=10**10)
    assert e.has_sub and e.subtitle.name == '2Q2026-季度回顧_2c_final.srt'
    assert e.title == '2Q2026-季度回顧'


def test_loose_final_beats_raw_with_video_name(tmp_path):
    """原始聽寫跟影片同名、定稿用資料夾名：要拿定稿。同名的定稿還是最優先。"""
    raw = make(tmp_path, 'X [abc].srt')
    final = make(tmp_path, 'X_2c_final.srt')
    assert cs.pick_subtitle(tmp_path, 'X [abc]', only_media=True) == final
    # 資料夾有好幾支影片時，不能確定定稿是誰的
    assert cs.pick_subtitle(tmp_path, 'X [abc]') == raw
    exact = make(tmp_path, 'X [abc]_2c_final.srt')
    assert cs.pick_subtitle(tmp_path, 'X [abc]', only_media=True) == exact


def test_same_file_in_two_folders_is_one(tmp_path):
    for name, video in (('A', 'X [abc123].webm'), ('A-OCR', 'X.webm')):
        folder = tmp_path / name
        folder.mkdir()
        with open(folder / video, 'wb') as f:
            f.truncate(20_000_000)
    entries = cs.plan_entries(tmp_path, now=10**10)
    assert len(entries) == 1


def test_wav_is_not_a_lesson(tmp_path):
    folder = tmp_path / '2603-月會-年度展望'
    folder.mkdir()
    (folder / '2603-月會.wav').write_bytes(b'w')
    (folder / '2603-月會-年度展望_sub.mkv').write_bytes(b'v')
    assert cs.plan_entries(tmp_path, now=10**10) == []


def test_title_drops_bracket_id(tmp_path):
    folder = tmp_path / '2026-全球經濟展望-財經M平方'
    folder.mkdir()
    (folder / '2604 產業趨勢特輯 [1000000001].mkv').write_bytes(b'1')
    (folder / '2609 講座 v2 [1000000002].mkv').write_bytes(b'22')
    titles = sorted(e.title for e in cs.plan_entries(tmp_path, now=10**10))
    assert titles == ['2604 產業趨勢特輯', '2609 講座 v2']


def test_audio_only_mp4_is_audio(tmp_path):
    source = tmp_path / 'call.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1', '-c:a', 'aac', str(source)], check=True)
    assert cs._has_video(source) is False
    assert cs._has_video(tmp_path / 'missing.mp4') is True


def test_one_broken_file_does_not_stop_the_rest(tmp_path, monkeypatch):
    src, dest = tmp_path / 'src', tmp_path / 'dest'
    dest.mkdir()
    make(src, 'a/a.mp4')
    make(src, 'b/b.mp4')
    monkeypatch.setattr(cs.time, 'time', lambda: NOW)
    done = []

    def publish(entry, output, hevc):
        if entry.source.stem == 'a':
            raise subprocess.CalledProcessError(234, ['ffmpeg'])
        done.append(entry.source.stem)

    monkeypatch.setattr(cs, '_publish', publish)
    report = cs.sync(src, dest, False, False)
    assert done == ['b']
    assert len(report.failed) == 1


def test_vp9_becomes_hevc(tmp_path):
    source, target = tmp_path / 'talk.mkv', tmp_path / 'video.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=d=1:s=320x240', '-f', 'lavfi',
                    '-i', 'sine=d=1', '-c:v', 'libvpx-vp9', '-c:a', 'libopus', str(source)], check=True)
    cs._remux(source, target)
    codecs = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0',
                             str(target)], check=True, capture_output=True, text=True).stdout.split()
    assert codecs == ['hevc', 'aac']


def test_video_gets_sound_file_once(tmp_path, fake_remux):
    """手機背景播放用的純聲音檔：影片有、音檔沒有；已經有就不重做；新影片從本機暫存檔抽。"""
    src, dest = tmp_path / 'src', tmp_path / 'dest'
    dest.mkdir()
    make(src, 'talk/X.mp4')
    make(src, 'audio/Y.m4a')
    cs.sync(src, dest, False, False)
    cs.sync(src, dest, False, False)
    entries = {entry.kind: dest / entry.id for entry in cs.plan_entries(src, NOW)}
    assert (entries['video'] / 'sound.m4a').read_bytes() == b'fake sound'
    assert not (entries['audio'] / 'sound.m4a').exists()
    sounds = [c for c in fake_remux if c[0] == 'sound']
    # 新影片在本機暫存時就抽聲音，不從 NAS 上那份整支讀回來；第二次同步不重做
    assert len(sounds) == 1 and sounds[0][1].name == 'video.mp4' and dest not in sounds[0][1].parents


def test_existing_output_gets_missing_sound(tmp_path, fake_remux):
    src, dest = tmp_path / 'src', tmp_path / 'dest'
    dest.mkdir()
    make(src, 'talk/X.mp4')
    cs.sync(src, dest, False, False)
    sound = next(dest.iterdir()) / 'sound.m4a'
    sound.unlink()
    report = cs.sync(src, dest, False, False)
    assert report.unchanged == 1 and sound.is_file()


def test_republished_video_gets_new_sound(tmp_path, fake_remux):
    src, dest = tmp_path / 'src', tmp_path / 'dest'
    dest.mkdir()
    source = make(src, 'talk/X.mp4')
    cs.sync(src, dest, False, False)
    sound = next(dest.iterdir()) / 'sound.m4a'
    sound.write_bytes(b'old sound')
    source.write_text('changed', encoding='utf-8')
    os.utime(source, (OLD + 60, OLD + 60))
    assert cs.sync(src, dest, False, False).done == 1
    assert sound.read_bytes() == b'fake sound'


def test_sound_failure_is_reported_but_video_stays(tmp_path, fake_remux, monkeypatch):
    src, dest = tmp_path / 'src', tmp_path / 'dest'
    dest.mkdir()
    make(src, 'talk/X.mp4')

    def fail(video, target):
        raise subprocess.CalledProcessError(1, 'ffmpeg')

    monkeypatch.setattr(cs, '_extract_sound', fail)
    report = cs.sync(src, dest, False, False)
    output = next(dest.iterdir())
    assert report.done == 1 and len(report.failed) == 1
    assert (output / 'video.mp4').is_file() and not (output / 'sound.m4a').exists()


def test_extract_sound_command(tmp_path, monkeypatch):
    commands = []
    monkeypatch.setattr(cs.subprocess, 'run', lambda command, **kw: commands.append(command))
    cs._extract_sound(tmp_path / 'video.mp4', tmp_path / 'sound.m4a')
    command = commands[0]
    assert command[command.index('-map') + 1] == '0:a:0'
    assert command[command.index('-c:a') + 1] == 'copy'
    assert '-vn' in command and command[-1] == str(tmp_path / 'sound.m4a')


def test_sat_courses_get_sound_files(tmp_path, monkeypatch):
    """線上課程 sat-* 的影片抽到同一門課的「聲音」資料夾；已有且比影片新就跳過，影片較新就重做。"""
    calls = []

    def extract(video, target):
        calls.append(video.name)
        target.write_bytes(b'sound')

    monkeypatch.setattr(cs, '_extract_sound', extract)
    courses = tmp_path / 'courses'
    first = make(courses, 'sat-甲/影片/0-1.mp4')
    make(courses, 'sat-甲/影片/1-1.mp4')
    make(courses, 'sat-甲/影片-小/0-1.mp4')
    make(courses, 'other-乙/影片/0-1.mp4')
    assert cs.backfill_sat_sound(courses) == []
    assert sorted(p.name for p in (courses / 'sat-甲' / '聲音').iterdir()) == ['0-1.m4a', '1-1.m4a']
    assert not (courses / 'other-乙' / '聲音').exists()
    assert cs.backfill_sat_sound(courses) == [] and len(calls) == 2
    future = time.time() + 3600
    os.utime(first, (future, future))
    cs.backfill_sat_sound(courses)
    assert calls == ['0-1.mp4', '1-1.mp4', '0-1.mp4']


def test_sat_sound_failure_is_listed(tmp_path, monkeypatch):
    def fail(video, target):
        raise subprocess.CalledProcessError(1, 'ffmpeg')

    monkeypatch.setattr(cs, '_extract_sound', fail)
    courses = tmp_path / 'courses'
    make(courses, 'sat-甲/影片/0-1.mp4')
    failed = cs.backfill_sat_sound(courses)
    assert len(failed) == 1 and '0-1.mp4' in failed[0]
    assert not (courses / 'sat-甲' / '聲音' / '0-1.m4a').exists()


def test_main_courses_option(tmp_path, monkeypatch):
    seen = []
    monkeypatch.setattr(cs, 'sync', lambda *args: cs.SyncReport())
    monkeypatch.setattr(cs, 'backfill_sat_sound', lambda courses, layout: seen.append(courses) or ['壞了'])
    monkeypatch.setattr(cs.Path, 'home', lambda: tmp_path)
    (tmp_path / 'Library' / 'Caches').mkdir(parents=True)
    assert cs.main(['--src', 'a', '--dest', 'b']) == 0 and seen == []
    assert cs.main(['--src', 'a', '--dest', 'b', '--courses', str(tmp_path)]) == 1
    assert seen == [tmp_path]


def test_sound_place_failure_keeps_video(tmp_path, fake_remux, monkeypatch):
    """聲音檔搬不上 NAS 時影片照樣完成、meta.json 照寫，不會隔晚整支重做。"""
    real_place = cs._place

    def place(source, target):
        if target.name == 'sound.m4a':
            target.with_name('.sound.m4a.part').write_bytes(b'half')
            raise OSError('NAS 斷線')
        real_place(source, target)

    monkeypatch.setattr(cs, '_place', place)
    monkeypatch.setattr(cs, '_backfill_sound', lambda output: None)
    src, dest = tmp_path / 'src', tmp_path / 'dest'
    dest.mkdir()
    make(src, 'talk/X.mp4')
    report = cs.sync(src, dest, False, False)
    output = next(dest.iterdir())
    assert report.done == 1 and not report.failed
    assert (output / 'meta.json').is_file() and not (output / 'sound.m4a').exists()
    assert not (output / '.sound.m4a.part').exists()
    assert cs.sync(src, dest, False, False).unchanged == 1


def test_main_rules_and_config(tmp_path, monkeypatch):
    """--rules 載入規則檔交給 sync；--config 的章節排法交給補聲音；--config 沒配 --courses 要報錯。"""
    seen = {}
    monkeypatch.setattr(cs, 'sync', lambda *args: seen.setdefault('rules', args[-1]) and cs.SyncReport())
    monkeypatch.setattr(cs, 'backfill_sat_sound', lambda courses, layout: seen.setdefault('layout', layout) and [])
    monkeypatch.setattr(cs.Path, 'home', lambda: tmp_path)
    (tmp_path / 'Library' / 'Caches').mkdir(parents=True)
    rules = make(tmp_path, 'rules.py', 'EXCLUDE = ("x-",)\n')
    config = make(tmp_path, 'shelf.json', json.dumps({'chapter_layout': {'prefix': 'course-'}}))
    assert cs.main(['--src', 'a', '--dest', 'b', '--rules', str(rules),
                    '--courses', str(tmp_path), '--config', str(config)]) == 0
    assert seen['rules'].EXCLUDE == ('x-',)
    assert seen['layout']['prefix'] == 'course-' and seen['layout']['video'] == '影片/{n}.mp4'
    with pytest.raises(SystemExit):
        cs.main(['--src', 'a', '--dest', 'b', '--config', str(config)])


def test_backfill_custom_layout(tmp_path, monkeypatch):
    """自訂的章節排法：影片與聲音的位置照設定。"""
    monkeypatch.setattr(cs, '_extract_sound', lambda video, target: target.write_bytes(b'sound'))
    make(tmp_path, 'course-a/videos/1-1.mp4')
    layout = {**cs.DEFAULT_SETTINGS['chapter_layout'], 'prefix': 'course-',
              'video': 'videos/{n}.mp4', 'sound': 'audio/{n}.m4a'}
    assert cs.backfill_sat_sound(tmp_path, layout) == []
    assert (tmp_path / 'course-a' / 'audio' / '1-1.m4a').read_bytes() == b'sound'


def test_backfill_multiple_prefixes_once(tmp_path, monkeypatch):
    seen = []

    def extract(video, target):
        seen.append(video.parent.parent.name)
        target.write_bytes(b'sound')

    monkeypatch.setattr(cs, '_extract_sound', extract)
    for name in ['sat-a', 'class-b', 'other-c']:
        make(tmp_path, f'{name}/影片/1-1.mp4')
    layout = {**cs.DEFAULT_SETTINGS['chapter_layout'], 'prefix': ['sat-', 'class-', 's']}
    assert cs.backfill_sat_sound(tmp_path, layout) == []
    assert sorted(seen) == ['class-b', 'sat-a']
