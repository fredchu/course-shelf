"""Plan and sync entries from a source folder without modifying the source tree.

Only an existing, writable destination is used. Media is staged before publishing;
meta.json is published last. Subtitle freshness is stored in sub.vtt's mtime so
meta.json retains the exact catalog interface (no private bookkeeping keys).
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path
import re
import fcntl
import shutil
import subprocess
import tempfile
import time
import sys
import unicodedata

# 章節清單排法的設定跟後台共用一份（server/shelf/catalog.py）
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
from shelf.catalog import DEFAULT_SETTINGS, chapter_prefixes, load_settings  # noqa: E402


VIDEO_EXTENSIONS = {'.mkv', '.mp4', '.webm'}
# .wav 是字幕流程的中間檔，不算課程
AUDIO_EXTENSIONS = {'.m4a', '.mp3', '.aac', '.opus', '.ogg'}
# 定稿一律先於其他字幕（跟影片同名的 .srt 多半是原始聽寫）
FINAL_SUFFIXES = ('_2c_final_fixed.srt', '_2c_final.srt')
OTHER_SUFFIXES = ('_zh-TW_corrected.srt', '.srt', '_zh-TW.srt', '.zh-TW.vtt', '.zh.vtt', '.vtt')
# 有些字幕用資料夾名當檔名，跟影片檔名對不上；資料夾只有一支影片時才用定稿和這些
LOOSE_OTHER_SUFFIXES = ('_zh-TW_corrected.srt', '_zh-TW.srt')
SETTLE_SECONDS = 600


@dataclass
class Entry:
    id: str
    kind: str
    title: str
    course: str
    course_title: str
    sort: list[int]
    date: str
    source_dir: str
    source_mtime: float
    source_size: int
    has_sub: bool
    source: Path
    subtitle: Path | None
    subtitle_mtime: float | None

    def metadata(self) -> dict:
        return {key: getattr(self, key) for key in (
            'id', 'kind', 'title', 'course', 'course_title', 'sort', 'date',
            'source_dir', 'source_mtime', 'source_size', 'has_sub', 'subtitle_mtime',
        )}


@dataclass
class SyncReport:
    done: int = 0
    unchanged: int = 0
    entries: list[Entry] = field(default_factory=list)
    excluded: list[str] = field(default_factory=list)
    waiting: list[str] = field(default_factory=list)
    failed: list[str] = field(default_factory=list)
    skipped: bool = False


def pick_subtitle(folder: Path, stem: str, only_media: bool = False) -> Path | None:
    """Match only this video's stem, never another video's or a review track."""
    for exact, loose in ((FINAL_SUFFIXES, FINAL_SUFFIXES), (OTHER_SUFFIXES, LOOSE_OTHER_SUFFIXES)):
        for suffix in exact:
            candidate = folder / (stem + suffix)
            if candidate.is_file():
                return candidate
        if only_media:
            for suffix in loose:
                found = sorted(p for p in folder.iterdir() if p.is_file() and p.name.endswith(suffix))
                if found:
                    return max(found, key=lambda p: p.stat().st_mtime)
    return None


def _named_date(name: str, fallback: date) -> date:
    # Try full dates before YYMM, without mistaking pieces of longer numbers.
    for pattern, short in ((r'(?<!\d)(\d{4})(\d{2})(\d{2})(?!\d)', False),
                           (r'(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)', False),
                           (r'(?<!\d)(\d{2})(\d{2})(?!\d)', True)):
        for match in re.finditer(pattern, name):
            parts = [int(p) for p in match.groups()]
            try:
                return date(2000 + parts[0], parts[1], 1) if short else date(*parts)
            except ValueError:
                continue
    return fallback


def classify(folder_name: str, mtime: float, rules=None) -> tuple[str, str, list[int], str, str]:
    """Classify one name; sibling-dependent numbered courses are resolved by planning.

    rules 是用 --rules 載入的規則檔：它的 classify(名稱, 備用日期) 回傳
    (課程代號, 課程名, 排序, 標題, 日期) 就用它的（標題給 None＝沿用資料夾名）；
    回傳 None 才走通用規則（名稱裡有日期就當講座，排序新的在前）。"""
    name = unicodedata.normalize('NFKC', folder_name)
    fallback = datetime.fromtimestamp(mtime).date()
    custom = getattr(rules, 'classify', None)
    if custom is not None:
        found = custom(name, fallback)
        if found is not None:
            course, course_title, order, title, day = found
            return course, course_title, order, title or folder_name, day
    day = _named_date(name, fallback)
    return 'talks', '講座', [-day.toordinal()], folder_name, day.isoformat()


def _excluded_name(name: str, rules=None) -> bool:
    return name.startswith(('_', 'test_') + tuple(getattr(rules, 'EXCLUDE', ())))


def load_rules(path: Path):
    """載入私人的檔名規則檔（一般的 Python 檔，可定義 classify 與 EXCLUDE）。"""
    spec = importlib.util.spec_from_file_location('course_sync_rules', path)
    if spec is None or spec.loader is None:
        raise SystemExit(f'讀不到規則檔：{path}')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _media(folder: Path, rules=None) -> list[Path]:
    return sorted(
        (path for path in folder.iterdir()
         if path.is_file() and not _excluded_name(path.name, rules)
         and path.suffix.lower() in VIDEO_EXTENSIONS | AUDIO_EXTENSIONS
         and not (path.suffix.lower() in VIDEO_EXTENSIONS and path.stem.endswith('_sub'))),
        key=lambda path: path.name,
    )


def _identifier(folder: Path, source: Path) -> str:
    # IDs become destination directory names: do not accept path traversal IDs.
    matches = re.findall(r'\[([A-Za-z0-9_-]+)\]', source.stem)
    if matches:
        return matches[-1]
    identity = f'{folder.name}/{source.stem}'
    return 'h-' + hashlib.sha1(identity.encode('utf-8')).hexdigest()[:12]


def _scan(root: Path, now: float, rules=None) -> SyncReport:
    report = SyncReport()
    folders: list[tuple[Path, list[Path]]] = []
    for folder in sorted(root.iterdir(), key=lambda path: path.name):
        if not folder.is_dir():
            if _excluded_name(folder.name, rules):
                report.excluded.append(folder.name)
            continue
        if _excluded_name(folder.name, rules):
            report.excluded.append(folder.name)
            continue
        media = _media(folder, rules)
        # 資料夾有影片時，音檔都是從影片抽出來的（檔名不一定相同），只留影片
        if any(p.suffix.lower() in VIDEO_EXTENSIONS for p in media):
            media = [p for p in media if p.suffix.lower() in VIDEO_EXTENSIONS]
        if not media:
            report.excluded.append(folder.name)
            continue
        folders.append((folder, media))

    numbered = {}
    for folder, _ in folders:
        match = re.fullmatch(r'(.+)-(\d+)', unicodedata.normalize('NFKC', folder.name))
        if match:
            numbered[folder] = (match.group(1), int(match.group(2)))
    counts = Counter(prefix for prefix, _ in numbered.values())
    chosen: dict[str, Entry] = {}
    same_file: dict[tuple[str, int], str] = {}
    for folder, media in folders:
        for source in media:
            stat = source.stat()
            subtitle = pick_subtitle(folder, source.stem, only_media=len(media) == 1)
            sub_mtime = subtitle.stat().st_mtime if subtitle else None
            if stat.st_mtime > now - SETTLE_SECONDS or (
                sub_mtime is not None and sub_mtime > now - SETTLE_SECONDS
            ):
                if folder.name not in report.waiting:
                    report.waiting.append(folder.name)
                continue
            course, course_title, order, title, day = classify(folder.name, stat.st_mtime, rules)
            title = re.sub(r'\s*\[[A-Za-z0-9_-]+\]', '', title).strip()
            if course == 'talks':
                if len(media) > 1:
                    _, _, order, title, day = classify(source.stem, stat.st_mtime, rules)
                    title = re.sub(r'\s*\[[A-Za-z0-9_-]+\]', '', title).strip()
                group = numbered.get(folder)
                if group and counts[group[0]] >= 2:
                    course = course_title = group[0]
                    order = [group[1]]
            entry = Entry(
                id=_identifier(folder, source),
                kind='video' if _has_video(source) else 'audio',
                title=title, course=course, course_title=course_title, sort=order, date=day,
                source_dir=str(folder), source_mtime=float(stat.st_mtime),
                source_size=stat.st_size, has_sub=subtitle is not None,
                source=source, subtitle=subtitle, subtitle_mtime=sub_mtime,
            )
            # 同一支影片被複製到兩個資料夾（例：-OCR 重跑版）時檔名可能不同，用副檔名＋大小認同一支
            if stat.st_size > 10_000_000:
                twin = same_file.get((source.suffix.lower(), stat.st_size))
                if twin is not None and twin != entry.id:
                    entry.id = twin
                same_file.setdefault((source.suffix.lower(), stat.st_size), entry.id)
            previous = chosen.get(entry.id)
            rank = lambda item: (item.kind == 'video',
                                 item.subtitle_mtime if item.subtitle_mtime is not None else float('-inf'))
            if previous is None or rank(entry) > rank(previous):
                chosen[entry.id] = entry
    report.entries = sorted(chosen.values(), key=lambda entry: (entry.course, entry.sort, entry.id))
    return report


def plan_entries(root: Path, now: float, rules=None) -> list[Entry]:
    """只讀不寫：看檔名、stat，並用 ffprobe 判斷是不是只有聲音（每支一次，約 50 毫秒）。"""
    return _scan(root, now, rules).entries


def srt_to_vtt(text: str) -> str:
    text = text.lstrip('\ufeff').replace('\r\n', '\n').replace('\r', '\n')
    text = re.sub(r'(\d{2}:\d{2}:\d{2}),(\d{3})', r'\1.\2', text)
    return 'WEBVTT\n\n' + text


def _has_video(source: Path) -> bool:
    """副檔名是 mp4 但裡面只有聲音（例：群組錄音）就當音檔。量不到就照副檔名。"""
    if source.suffix.lower() not in VIDEO_EXTENSIONS:
        return False
    try:
        probe = subprocess.run(
            ['ffprobe', '-v', 'error', '-select_streams', 'v:0',
             '-show_entries', 'stream=codec_type', '-of', 'default=nw=1:nk=1', str(source)],
            capture_output=True, text=True,
        )
    except OSError:
        return True
    return probe.returncode != 0 or bool(probe.stdout.strip())


def _remux(source: Path, target: Path, hevc: bool = False) -> None:
    """Invoke ffmpeg without a shell. The caller supplies a staged output path."""
    command = ['ffmpeg', '-v', 'error', '-nostats', '-y', '-i', str(source)]
    if target.suffix == '.mp4':
        probe = subprocess.run(
            ['ffprobe', '-v', 'error', '-select_streams', 'a:0',
             '-show_entries', 'stream=codec_name', '-of', 'default=nw=1:nk=1', str(source)],
            check=True, capture_output=True, text=True,
        )
        audio_codec = 'copy' if probe.stdout.strip() == 'aac' else 'aac'
        video = subprocess.run(
            ['ffprobe', '-v', 'error', '-select_streams', 'v:0',
             '-show_entries', 'stream=codec_name', '-of', 'default=nw=1:nk=1', str(source)],
            check=True, capture_output=True, text=True,
        ).stdout.strip()
        # VP9、AV1 在 iPhone／M1 的 Safari 播不了，轉成 HEVC；h264、HEVC 只換殼。
        # 用軟體 x265 不用 Mac 硬體：硬體檔案大 3～4 倍（每小時 490MB 對 135MB），畫面看不出差別
        transcode = hevc or video not in ('h264', 'hevc')
        command += ['-map', '0:v:0', '-map', '0:a:0', '-c:v']
        command += (['libx265', '-preset', 'fast', '-crf', '28', '-x265-params', 'log-level=error',
                     '-tag:v', 'hvc1'] if transcode else ['copy'])
        command += ['-c:a', audio_codec]
    else:
        command += ['-map', '0:a:0', '-c:a', 'copy']
    command += ['-movflags', '+faststart', str(target)]
    subprocess.run(command, check=True)


def _unchanged(entry: Entry, output: Path) -> bool:
    try:
        metadata = json.loads((output / 'meta.json').read_text(encoding='utf-8'))
        if not isinstance(metadata, dict):
            return False
        if any(metadata.get(key) != getattr(entry, key)
               for key in ('source_mtime', 'source_size', 'has_sub', 'subtitle_mtime')):
            return False
        media = output / ('video.mp4' if entry.kind == 'video' else 'audio.m4a')
        if not media.is_file():
            return False
        # 字幕改過沒有看 meta.json 記的時間：NAS 收檔時會把檔案時間改成搬檔當下，比了永遠不一樣
        return (output / 'sub.vtt').is_file() == entry.has_sub
    except PermissionError:
        raise
    except (OSError, ValueError):
        return False


def _publish(entry: Entry, output: Path, hevc: bool) -> None:
    output.mkdir(exist_ok=True)
    # 先在本機換殼：ffmpeg 的 faststart 會整檔重讀重寫，直接寫 NAS 只剩每秒不到 1MB
    with tempfile.TemporaryDirectory(prefix='course-sync-') as temporary:
        stage = Path(temporary)
        media_name = 'video.mp4' if entry.kind == 'video' else 'audio.m4a'
        _remux(entry.source, stage / media_name, hevc)
        if entry.subtitle is not None:
            text = entry.subtitle.read_text(encoding='utf-8-sig')
            if entry.subtitle.suffix.lower() == '.srt':
                text = srt_to_vtt(text)
            (stage / 'sub.vtt').write_text(text, encoding='utf-8')
            os.utime(stage / 'sub.vtt', (entry.subtitle_mtime, entry.subtitle_mtime))
        metadata = entry.metadata()
        metadata['duration'] = probe_duration(stage / media_name)
        (stage / 'meta.json').write_text(
            json.dumps(metadata, ensure_ascii=False, indent=2) + '\n', encoding='utf-8',
        )
        # 純聲音檔趁影片還在本機就抽，免得搬上 NAS 後再整支讀回來；抽失敗就留給後面的補做重試
        sound = stage / 'sound.m4a'
        if entry.kind == 'video':
            try:
                _extract_sound(stage / media_name, sound)
            except (OSError, subprocess.CalledProcessError):
                sound.unlink(missing_ok=True)
        # 影片換了，舊的純聲音檔對不上：先刪
        (output / 'sound.m4a').unlink(missing_ok=True)
        _place(stage / media_name, output / media_name)
        if sound.is_file():
            # 聲音檔搬不上去不能拖累影片：meta.json 沒寫成，隔晚整支會重做。留給後面的補做重試
            try:
                _place(sound, output / 'sound.m4a')
            except OSError:
                try:  # 搬到一半留下的是 .part 半成品；NAS 整個斷線時連刪都會失敗，就留給下次蓋掉
                    (output / '.sound.m4a.part').unlink(missing_ok=True)
                except OSError:
                    pass
        if entry.has_sub:
            _place(stage / 'sub.vtt', output / 'sub.vtt')
        else:
            (output / 'sub.vtt').unlink(missing_ok=True)
        _place(stage / 'meta.json', output / 'meta.json')


def probe_duration(media: Path) -> float | None:
    """片長（秒）。網站上沒看過的堂次靠它顯示長度；量不到就回 None。"""
    try:
        out = subprocess.run(
            ['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', str(media)],
            check=True, capture_output=True, text=True,
        ).stdout.strip()
        return round(float(out), 1)
    except (OSError, subprocess.CalledProcessError, ValueError):
        return None


def _backfill_duration(output: Path, kind: str) -> None:
    """舊版同步寫的 meta.json 沒有片長：只補寫 meta.json，不重搬影片。"""
    meta_path = output / 'meta.json'
    try:
        metadata = json.loads(meta_path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return
    if not isinstance(metadata, dict) or metadata.get('duration'):
        return
    duration = probe_duration(output / ('video.mp4' if kind == 'video' else 'audio.m4a'))
    if duration is None:
        return
    metadata['duration'] = duration
    with tempfile.TemporaryDirectory(prefix='course-sync-') as temporary:
        stage = Path(temporary) / 'meta.json'
        stage.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        _place(stage, meta_path)


def _extract_sound(video: Path, target: Path) -> None:
    """從影片抽出聲音另存（不重新壓縮）。手機背景播放時聲音播放器抓這個小檔，不必再下載一次整支影片。"""
    subprocess.run(['ffmpeg', '-v', 'error', '-nostats', '-y', '-i', str(video), '-vn', '-map', '0:a:0',
                    '-c:a', 'copy', '-movflags', '+faststart', str(target)], check=True)


def _backfill_sound(output: Path) -> None:
    """影片沒有純聲音檔就補一個；已經有就跳過。"""
    video, sound = output / 'video.mp4', output / 'sound.m4a'
    if not video.is_file() or sound.is_file():
        return
    with tempfile.TemporaryDirectory(prefix='course-sync-') as temporary:
        stage = Path(temporary) / 'sound.m4a'
        _extract_sound(video, stage)
        _place(stage, sound)


def backfill_sat_sound(courses: Path, layout: dict = DEFAULT_SETTINGS['chapter_layout']) -> list[str]:
    """照章節清單排的課程（預設 sat-*）也抽純聲音檔，放在設定的「聲音」位置（預設跟「影片-小」並列）。
    已有且比影片新就跳過；影片換過就重做。回傳失敗清單。"""
    failed = []
    head, tail = layout['video'].split('{n}')
    prefixes = chapter_prefixes(layout)
    for course in sorted(c for c in courses.glob('*') if c.is_dir() and c.name.startswith(prefixes)):
        for video in sorted(course.glob(head + '*' + tail)):
            number = video.relative_to(course).as_posix()[len(head):-len(tail) or None]
            target = course / layout['sound'].format(n=number)
            try:
                if target.is_file() and target.stat().st_mtime >= video.stat().st_mtime:
                    continue
                target.parent.mkdir(exist_ok=True)
                with tempfile.TemporaryDirectory(prefix='course-sync-') as temporary:
                    stage = Path(temporary) / 'sound.m4a'
                    _extract_sound(video, stage)
                    _place(stage, target)
            except (OSError, subprocess.CalledProcessError) as error:
                failed.append(f'{video}（抽聲音）：{error}')
    return failed


def _place(source: Path, target: Path) -> None:
    """跨磁碟搬檔：先複製成 .part 再改名，NAS 上不會出現寫一半的檔案。保留修改時間。"""
    part = target.with_name('.' + target.name + '.part')
    shutil.copy2(source, part)
    os.replace(part, target)


def sync(root: Path, dest: Path, hevc: bool, dry_run: bool, rules=None) -> SyncReport:
    if not dry_run and (not dest.is_dir() or not os.access(dest, os.W_OK | os.X_OK)):
        print(f'目的地不存在或不可寫，略過：{dest}')
        return SyncReport(skipped=True)
    report = _scan(root, time.time(), rules)
    for entry in report.entries:
        if not dry_run:
            try:
                unchanged = _unchanged(entry, dest / entry.id)
            except PermissionError as error:
                # 背景排程沒有網路磁碟權限時每支都讀不到：當成有變會整批重轉一整天又全部寫不進去
                report.failed.append(f'讀不到目的地，整批停下（背景排程的 Python 要有完整磁碟取用權）：{error}')
                break
        if dry_run:
            print(f'{entry.id}\t{entry.course}\t{entry.title}\thas_sub={entry.has_sub}')
        elif unchanged:
            report.unchanged += 1
            _backfill_duration(dest / entry.id, entry.kind)
        else:
            # 一支壞檔不能擋住後面整批
            try:
                _publish(entry, dest / entry.id, hevc)
                report.done += 1
            except (OSError, subprocess.CalledProcessError) as error:
                report.failed.append(f'{entry.source}：{error}')
        if not dry_run and entry.kind == 'video':
            try:
                _backfill_sound(dest / entry.id)
            except (OSError, subprocess.CalledProcessError) as error:
                report.failed.append(f'{entry.source}（抽聲音）：{error}')
    for name in report.excluded:
        print(f'排除：{name}')
    for name in report.waiting:
        print(f'等下次：{name}')
    for name in report.failed:
        print(f'失敗：{name}')
    print(f'總計 {len(report.entries)} 筆，完成 {report.done}，未變 {report.unchanged}，'
          f'排除 {len(report.excluded)}，等下次 {len(report.waiting)}，失敗 {len(report.failed)}')
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='把來源資料夾的影片整理進課架資料夾（目的地須事先存在）')
    parser.add_argument('--src', required=True, type=Path, help='來源資料夾')
    parser.add_argument('--dest', required=True, type=Path, help='目的地資料夾')
    parser.add_argument('--hevc', action='store_true', help='將影片轉為 HEVC')
    parser.add_argument('--dry-run', action='store_true', help='只列出計畫，不寫入')
    parser.add_argument('--courses', type=Path, help='照章節清單排的課程資料夾：替這些課補純聲音檔')
    parser.add_argument('--config', type=Path, help='跟後台同一份設定檔（只用 chapter_layout）')
    parser.add_argument('--rules', type=Path, help='私人檔名規則檔（Python 檔，定義 classify／EXCLUDE）')
    args = parser.parse_args(argv)
    if args.config and args.courses is None:
        parser.error('--config 只在有 --courses 時用得到')
    rules = load_rules(args.rules) if args.rules else None
    layout = load_settings(str(args.config) if args.config else None)['chapter_layout']
    # 同一台機器同時只跑一個（例：第一次同步還沒跑完，03:30 排程又啟動）
    lock = open(Path.home() / 'Library' / 'Caches' / 'course-sync.lock', 'w')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print('另一個同步正在跑，這次略過')
        return 0
    report = sync(args.src, args.dest, args.hevc, args.dry_run, rules)
    failed = list(report.failed)
    if args.courses is not None and not args.dry_run and layout:
        sat_failed = backfill_sat_sound(args.courses, layout)
        for name in sat_failed:
            print(f'失敗：{name}')
        failed += sat_failed
    return 1 if failed else 0


if __name__ == '__main__':
    raise SystemExit(main())
