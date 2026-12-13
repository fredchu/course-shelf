"""讀同步好的課架資料夾，與照章節清單排的課程資料夾；只讀不寫。"""
# 同步工具也會讀這個檔，它在 Mac 上用系統內建的 Python 3.9 跑
from __future__ import annotations

from dataclasses import dataclass, field
import hashlib
import json
from pathlib import Path
import re


# 預設設定；SHELF_CONFIG 指到的 JSON 檔可以逐項蓋掉
DEFAULT_SETTINGS = {
    # 指定某門課的書標顏色與字，例：{"talks": {"color": "#44526E", "mark": "講"}}；沒列的課照課程代號自動配色
    'labels': {},
    # 課程分類：列的順序就是首頁排序；prefix／ids 決定哪些課歸這類，default 收其他的課
    'groups': [
        {'id': 'series', 'unit': {'zh-TW': '集', 'en': 'episodes'}, 'default': True},
        {'id': 'sat', 'unit': {'zh-TW': '堂', 'en': 'lessons'}},
        {'id': 'talks', 'unit': {'zh-TW': '場', 'en': 'talks'}, 'ids': ['talks']},
    ],
    # 第二種資料夾排法：一門課一個資料夾，用章節清單列堂次，{n} 是堂號。設成 null 就不讀
    'chapter_layout': {
        'prefix': 'sat-',
        'group': 'sat',
        'chapters': '章節清單.md',
        'video': '影片/{n}.mp4',
        'small': '影片-小/{n}.mp4',
        'sub': '字幕/{n}.zh.vtt',
        'handout': '講義/{n} 課程講義.pdf',
        'sound': '聲音/{n}.m4a',
        'parts': '段落/{n}.json',
    },
}


def chapter_prefixes(layout: dict) -> tuple[str, ...]:
    prefixes = layout['prefix']
    if isinstance(prefixes, str):
        return (prefixes,)
    if not isinstance(prefixes, list) or not prefixes or any(not isinstance(p, str) for p in prefixes):
        raise ValueError('chapter_layout.prefix 要是字串或非空的字串陣列')
    return tuple(prefixes)


def load_settings(path: str | None) -> dict:
    """讀設定檔，沒寫的項目用預設值。有指定檔案卻讀不到就直接報錯，不默默改用預設。"""
    settings = dict(DEFAULT_SETTINGS)
    if not path:
        return settings
    custom = json.loads(Path(path).read_text(encoding='utf-8'))
    if not isinstance(custom, dict):
        raise ValueError(f'設定檔格式不對：{path}')
    unknown = set(custom) - set(DEFAULT_SETTINGS)
    if unknown:
        raise ValueError(f'設定檔有不認得的項目：{", ".join(sorted(unknown))}')
    settings.update(custom)
    if settings['chapter_layout'] is not None:
        settings['chapter_layout'] = {**DEFAULT_SETTINGS['chapter_layout'], **settings['chapter_layout']}
        chapter_prefixes(settings['chapter_layout'])
    if not any(g.get('default') for g in settings['groups']):
        raise ValueError('設定檔的 groups 要有一類標 default')
    return settings


def group_of(course_id: str, groups: list[dict]) -> str:
    for g in groups:
        if course_id in g.get('ids', ()) or ('prefix' in g and course_id.startswith(g['prefix'])):
            return g['id']
    return next(g['id'] for g in groups if g.get('default'))


@dataclass
class Video:
    id: str
    kind: str
    title: str
    course: str
    chapter: str | None
    sort: tuple
    date: str | None
    file: Path
    small: Path | None
    sub: Path | None
    handout: Path | None
    duration_hint: str | None
    # 手機背景播放用的純聲音檔（同步工具從影片抽出）；沒有時前台改用整支影片
    sound: Path | None = None
    # 段落檔（點時間跳轉）該在的位置；後台每次現讀，所以不先檢查存不存在
    parts: Path | None = None


@dataclass
class Course:
    id: str
    title: str
    group: str
    chapters: list[tuple[str, list[str]]]


@dataclass
class Catalog:
    videos: dict[str, Video] = field(default_factory=dict)
    courses: list[Course] = field(default_factory=list)
    ok: bool = True
    problem: str | None = None


def parse_chapters(md: str) -> list[tuple[str, list[tuple[str, str, str]]]]:
    chapters = []
    for line in md.splitlines():
        heading = re.fullmatch(r'##\s+(.+?)\s*', line.strip())
        if heading:
            chapters.append((heading[1], []))
            continue
        entry = re.fullmatch(r'-\s+(\d+(?:-\d+)+)\s+(.+?)\s*｜\s*(\d{2}:\d{2}:\d{2})\s*', line.strip())
        if entry and chapters and entry[3] != '00:00:00':
            chapters[-1][1].append((entry[1], entry[2], entry[3]))
    return chapters


def _hms(seconds) -> str | None:
    """meta.json 的片長（秒）轉成跟 sat 章節清單一樣的 HH:MM:SS。"""
    if not isinstance(seconds, (int, float)) or seconds <= 0:
        return None
    s = int(round(seconds))
    return f'{s // 3600:02d}:{s % 3600 // 60:02d}:{s % 60:02d}'


def _optional(path: Path) -> Path | None:
    return path if path.is_file() else None


def scan(shelf_dir: Path, courses_dir: Path, settings: dict = DEFAULT_SETTINGS) -> Catalog:
    result = Catalog()
    layout = settings['chapter_layout']
    try:
        # Both roots must be available before replacing a previously good catalog.
        if not shelf_dir.is_dir() or not courses_dir.is_dir():
            raise OSError('來源資料夾不存在')
        courses = {}
        for folder in sorted(shelf_dir.iterdir()):
            meta_path = folder / 'meta.json'
            if not folder.is_dir() or not meta_path.is_file():
                continue
            # 單支 meta.json 壞掉只跳過那一支，不讓整個目錄變成「讀不到」
            try:
                meta = json.loads(meta_path.read_text(encoding='utf-8'))
                vid, kind, cid = meta['id'], meta['kind'], meta['course']
                meta['title'], meta['course_title'], tuple(meta['sort'])
            except (ValueError, KeyError, TypeError):
                continue
            if not re.fullmatch(r'[\w-]+', vid) or kind not in ('video', 'audio'):
                continue
            media = folder / ('video.mp4' if kind == 'video' else 'audio.m4a')
            if not media.is_file():
                continue
            result.videos[vid] = Video(
                vid, kind, meta['title'], cid, None, tuple(meta['sort']),
                meta.get('date'), media, None, _optional(folder / 'sub.vtt'), None,
                _hms(meta.get('duration')),
                _optional(folder / 'sound.m4a') if kind == 'video' else None,
                folder / 'parts.json',
            )
            if cid not in courses:
                courses[cid] = Course(cid, meta['course_title'], group_of(cid, settings['groups']), [('', [])])
            courses[cid].chapters[0][1].append(vid)
        for course in courses.values():
            course.chapters[0][1].sort(key=lambda vid: (result.videos[vid].sort, vid))
        result.courses.extend(courses.values())

        for folder in sorted(courses_dir.iterdir()) if layout else ():
            prefix = next((p for p in chapter_prefixes(layout) if folder.name.startswith(p)), None)
            if not folder.is_dir() or prefix is None:
                continue
            chapter_file = folder / layout['chapters']
            if not chapter_file.is_file():
                continue
            course = Course(folder.name, folder.name.removeprefix(prefix), layout['group'], [])
            at = lambda key, number: folder / layout[key].format(n=number)
            for chapter_index, (title, entries) in enumerate(parse_chapters(chapter_file.read_text(encoding='utf-8'))):
                ids = []
                for index, (number, name, duration) in enumerate(entries):
                    media = at('video', number)
                    if not media.is_file():
                        continue
                    # 代號照影片相對路徑（去掉副檔名）算：預設排法下跟以前一樣，進度不會掉
                    relative = Path(layout['video'].format(n=number)).with_suffix('').as_posix()
                    vid = 'h-' + hashlib.sha1(f'{folder.name}/{relative}'.encode()).hexdigest()[:12]
                    result.videos[vid] = Video(
                        vid, 'video', name, course.id, title, (chapter_index, index), None,
                        media, _optional(at('small', number)),
                        _optional(at('sub', number)),
                        _optional(at('handout', number)), duration,
                        _optional(at('sound', number)),
                        at('parts', number),
                    )
                    ids.append(vid)
                course.chapters.append((title, ids))
            if any(ids for _, ids in course.chapters):
                result.courses.append(course)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        return Catalog(ok=False, problem=f'目錄無法讀取：{exc}')
    return result
