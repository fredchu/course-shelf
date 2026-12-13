import hashlib
import json
import pytest

from shelf.catalog import DEFAULT_SETTINGS, load_settings, parse_chapters, scan


CHAPTERS = """> 00:00:00＝尚未上架
## CH0 前言
- 0-1 水彩入門：從一枝筆開始｜00:11:06
## CH1 重新定義知識管理
- 1-1 為什麼會有知識焦慮？如何解決？｜00:15:45
- 1-2 建立知識連結｜00:12:30
- 1-3 開始筆記｜00:10:00
- 9-9 X｜00:00:00
"""


def roots(tmp_path):
    shelf, courses = tmp_path / 'shelf', tmp_path / 'courses'
    shelf.mkdir()
    courses.mkdir()
    return shelf, courses


def test_default_units_are_locale_maps():
    assert [g['unit'] for g in load_settings(None)['groups']] == [
        {'zh-TW': '集', 'en': 'episodes'},
        {'zh-TW': '堂', 'en': 'lessons'},
        {'zh-TW': '場', 'en': 'talks'},
    ]


def test_load_settings_accepts_unit_maps_and_legacy_strings(tmp_path):
    config = tmp_path / 'shelf.json'
    groups = [
        {'id': 'series', 'unit': {'zh-TW': '集', 'en': 'episodes'}, 'default': True},
        {'id': 'legacy', 'unit': '堂'},
        {'id': 'no-unit'},
    ]
    config.write_text(json.dumps({'groups': groups}), encoding='utf-8')
    assert load_settings(str(config))['groups'] == groups


def test_parse_chapters():
    assert parse_chapters(CHAPTERS) == [
        ('CH0 前言', [('0-1', '水彩入門：從一枝筆開始', '00:11:06')]),
        ('CH1 重新定義知識管理', [
            ('1-1', '為什麼會有知識焦慮？如何解決？', '00:15:45'),
            ('1-2', '建立知識連結', '00:12:30'),
            ('1-3', '開始筆記', '00:10:00'),
        ]),
    ]


def test_skips_unreleased():
    assert parse_chapters('## CH9\n- 9-9 X｜00:00:00') == [('CH9', [])]


def test_sat_files(tmp_path):
    shelf, courses = roots(tmp_path)
    course = courses / 'sat-水彩入門'
    course.mkdir()
    (course / '章節清單.md').write_text(CHAPTERS)
    paths = ['影片/1-2.mp4', '影片-小/1-2.mp4', '字幕/1-2.zh.vtt', '講義/1-2 課程講義.pdf']
    for name in paths:
        target = course / name
        target.parent.mkdir(exist_ok=True)
        target.touch()
    result = scan(shelf, courses)
    vid = 'h-' + hashlib.sha1('sat-水彩入門/影片/1-2'.encode()).hexdigest()[:12]
    assert result.ok
    assert list(result.videos) == [vid]
    video = result.videos[vid]
    assert [video.file, video.small, video.sub, video.handout] == [course / p for p in paths]
    assert video.chapter == 'CH1 重新定義知識管理'
    assert video.duration_hint == '00:12:30'
    assert result.courses[0].title == '水彩入門'
    assert result.courses[0].group == 'sat'
    assert result.courses[0].chapters[-1] == ('CH1 重新定義知識管理', [vid])


def test_ignores_other_prefixes(tmp_path):
    shelf, courses = roots(tmp_path)
    (courses / 'other-攝影課').mkdir()
    assert scan(shelf, courses).courses == []


def test_multiple_chapter_prefixes_preserve_titles_and_ids(tmp_path):
    shelf, courses = roots(tmp_path)
    for name in ['sat-Watercolour', 'class-Notes', 'other-Ignore']:
        folder = courses / name
        (folder / '影片').mkdir(parents=True)
        (folder / '章節清單.md').write_text(CHAPTERS)
        (folder / '影片/1-2.mp4').touch()
    settings = {**DEFAULT_SETTINGS, 'chapter_layout': {
        **DEFAULT_SETTINGS['chapter_layout'], 'prefix': ['sat-', 'class-']}}
    result = scan(shelf, courses, settings)
    assert result.ok
    assert {c.id: c.title for c in result.courses} == {
        'sat-Watercolour': 'Watercolour', 'class-Notes': 'Notes'}
    assert set(result.videos) == {
        'h-' + hashlib.sha1(f'{name}/影片/1-2'.encode()).hexdigest()[:12]
        for name in ['sat-Watercolour', 'class-Notes']}


@pytest.mark.parametrize('prefix', [[], ['sat-', 1], 1, None])
def test_rejects_invalid_chapter_prefixes(tmp_path, prefix):
    config = tmp_path / 'shelf.json'
    config.write_text(json.dumps({'chapter_layout': {'prefix': prefix}}))
    with pytest.raises(ValueError, match='chapter_layout.prefix'):
        load_settings(str(config))


def test_reads_meta_json(tmp_path):
    shelf, courses = roots(tmp_path)
    folder = shelf / '1000000001'
    folder.mkdir()
    (folder / 'meta.json').write_text(json.dumps({
        'id': folder.name, 'kind': 'video', 'title': '同學Q&A 20260602',
        'course': 'talks', 'course_title': '講座', 'sort': [-739769],
        'date': '2026-06-02', 'has_sub': False, 'duration': 4197.4,
    }))
    (folder / 'video.mp4').touch()
    result = scan(shelf, courses)
    video = result.videos[folder.name]
    assert video.kind == 'video'
    assert video.duration_hint == '01:09:57'
    assert video.sub is None
    assert video.sort == (-739769,)
    assert result.courses[0].chapters == [('', [folder.name])]


def test_missing_nas(tmp_path):
    result = scan(tmp_path / 'missing', tmp_path / 'also-missing')
    assert result.ok is False
    assert '無法讀取' in result.problem


def test_missing_courses_nas(tmp_path):
    shelf = tmp_path / 'shelf'
    shelf.mkdir()
    assert scan(shelf, tmp_path / 'missing').ok is False


def test_audio_and_sort_order(tmp_path):
    shelf, courses = roots(tmp_path)
    for vid, number in [('later', 2), ('earlier', 1)]:
        folder = shelf / vid
        folder.mkdir()
        (folder / 'meta.json').write_text(json.dumps({
            'id': vid, 'kind': 'audio', 'title': vid, 'course': 'series',
            'course_title': '系列', 'sort': [number], 'date': None,
        }))
        (folder / 'audio.m4a').touch()
    result = scan(shelf, courses)
    assert result.courses[0].group == 'series'
    assert result.courses[0].chapters == [('', ['earlier', 'later'])]
    assert result.videos['earlier'].file.name == 'audio.m4a'


def test_bad_meta_skips_only_that_entry(tmp_path):
    from shelf.catalog import scan
    shelf, courses = tmp_path / 'shelf', tmp_path / 'courses'
    courses.mkdir()
    good, bad = shelf / 'good1', shelf / 'bad1'
    good.mkdir(parents=True); bad.mkdir()
    (good / 'video.mp4').write_bytes(b'v'); (bad / 'video.mp4').write_bytes(b'v')
    (good / 'meta.json').write_text('{"id":"good1","kind":"video","title":"好","course":"talks","course_title":"講座","sort":[1],"date":null}', encoding='utf-8')
    (bad / 'meta.json').write_text('{壞掉', encoding='utf-8')
    catalog = scan(shelf, courses)
    assert catalog.ok and list(catalog.videos) == ['good1']


def test_reads_sound_file_and_old_saved_catalog(tmp_path):
    from shelf.store import Store

    shelf, courses = roots(tmp_path)
    folder = shelf / 'vid1'
    folder.mkdir()
    (folder / 'meta.json').write_text(json.dumps({
        'id': 'vid1', 'kind': 'video', 'title': '一', 'course': 'talks',
        'course_title': '講座', 'sort': [1], 'date': None,
    }))
    (folder / 'video.mp4').touch()
    (folder / 'sound.m4a').touch()
    result = scan(shelf, courses)
    assert result.videos['vid1'].sound == folder / 'sound.m4a'
    store = Store(tmp_path / 'state')
    store.save_catalog(result)
    assert store.load_catalog().videos['vid1'].sound == folder / 'sound.m4a'
    # 加聲音檔之前存下的目錄沒有 sound 欄位，也要讀得回來
    row = json.loads(store._conn.execute('SELECT data FROM catalog WHERE id=1').fetchone()['data'])
    del row['videos']['vid1']['sound']
    with store._conn:
        store._conn.execute('UPDATE catalog SET data=? WHERE id=1', (json.dumps(row),))
    assert store.load_catalog().videos['vid1'].sound is None


def test_custom_chapter_layout(tmp_path):
    """第二種排法的前綴與內層資料夾名都照設定檔；設成 null 就整個不讀。"""
    shelf, courses = roots(tmp_path)
    course = courses / 'class-Notes'
    (course / 'videos').mkdir(parents=True)
    (course / 'chapters.md').write_text(CHAPTERS)
    (course / 'videos' / '1-2.mp4').touch()
    (course / 'subs').mkdir()
    (course / 'subs' / '1-2.vtt').touch()
    config = tmp_path / 'shelf.json'
    config.write_text(json.dumps({'chapter_layout': {
        'prefix': 'class-', 'group': 'class', 'chapters': 'chapters.md',
        'video': 'videos/{n}.mp4', 'sub': 'subs/{n}.vtt'}}))
    settings = load_settings(str(config))
    assert settings['chapter_layout']['handout'] == DEFAULT_SETTINGS['chapter_layout']['handout']
    result = scan(shelf, courses, settings)
    [video] = result.videos.values()
    assert video.id == 'h-' + hashlib.sha1('class-Notes/videos/1-2'.encode()).hexdigest()[:12]
    assert video.sub == course / 'subs' / '1-2.vtt' and video.handout is None
    assert (result.courses[0].title, result.courses[0].group) == ('Notes', 'class')
    config.write_text(json.dumps({'chapter_layout': None}))
    assert scan(shelf, courses, load_settings(str(config))).courses == []


def test_rejects_path_like_ids(tmp_path):
    """meta.json 的 id 會變成網址與縮圖檔名：帶斜線或點點的一律跳過。"""
    shelf, courses = roots(tmp_path)
    for name, vid in [('a', '../evil'), ('b', 'x/y'), ('c', '..'), ('d', 'ok-1')]:
        folder = shelf / name
        folder.mkdir()
        (folder / 'meta.json').write_text(json.dumps({
            'id': vid, 'kind': 'video', 'title': 't', 'course': 'c', 'course_title': 'c', 'sort': [1]}))
        (folder / 'video.mp4').touch()
    assert list(scan(shelf, courses).videos) == ['ok-1']
