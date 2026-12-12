"""產生範例資料：幾支彩條測試片＋假字幕＋假段落，裝好就看得到畫面。

用法：python3 scripts/make_sample.py [目的地，預設 ./media] [--seed URL] [--seed-only]
需要 ffmpeg（僅 --seed-only 時不需要）。會產生 media/shelf（每支影片一個資料夾）與 media/courses（章節清單排法），
並可選擇把範例備註與學習卡匯入執行中的課架伺服器。
Make sample media (colour-bar test videos, subtitles, chapters) so a fresh install has something to show,
and optionally seed sample notes and a learning card into a running course-shelf server.
"""
import argparse
import json
from pathlib import Path
import subprocess
import time
import urllib.request

SECONDS = 75  # 縮圖從第 60 秒截，片子要比 60 秒長
SAMPLE_CARD = Path(__file__).resolve().parent.parent / 'docs' / 'examples' / 'sample-card.json'
TALK_ID = 'talk-opening'
TALK_TITLE = '20261001 範例講座：開場'
TALK_COURSE = 'talks'
TALK_COURSE_TITLE = '講座'


def video(target: Path):
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([
        'ffmpeg', '-v', 'error', '-y',
        '-f', 'lavfi', '-i', f'testsrc2=size=640x360:rate=24:duration={SECONDS}',
        '-f', 'lavfi', '-i', f'sine=frequency=440:duration={SECONDS}',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', str(target),
    ], check=True)


def audio(target: Path):
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'sine=frequency=330:duration={SECONDS}',
                    '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', str(target)], check=True)


def subtitles(target: Path, lines: list[str]):
    cues = [f'00:00:{i * 10:02d}.000 --> 00:00:{i * 10 + 8:02d}.000\n{text}' for i, text in enumerate(lines)]
    target.write_text('WEBVTT\n\n' + '\n\n'.join(cues) + '\n', encoding='utf-8')


def entry(shelf: Path, vid: str, kind: str, title: str, course: str, course_title: str, sort: list, date: str):
    folder = shelf / vid
    if kind == 'video':
        video(folder / 'video.mp4')
    else:
        audio(folder / 'audio.m4a')
    meta = dict(id=vid, kind=kind, title=title, course=course, course_title=course_title,
                sort=sort, date=date, duration=float(SECONDS))
    (folder / 'meta.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return folder


def make_media(root: Path):
    shelf, courses = root / 'shelf', root / 'courses'
    shelf.mkdir(parents=True, exist_ok=True)
    courses.mkdir(parents=True, exist_ok=True)

    # 第一種排法：每支影片一個資料夾。course 是 talks 的歸「講座」，其他同名的歸成一門課
    talk = entry(shelf, TALK_ID, 'video', TALK_TITLE, TALK_COURSE, TALK_COURSE_TITLE, [-1], '2026-10-01')
    subtitles(talk / 'sub.vtt', ['大家好，這是範例字幕。', '字幕會跟著影片走。', '可以在設定裡關掉。'])
    (talk / 'parts.json').write_text(json.dumps(
        [{'start': 0, 'title': '開場'}, {'start': 30, 'title': '重點'}, {'start': 60, 'title': '結語'}],
        ensure_ascii=False) + '\n', encoding='utf-8')
    entry(shelf, 'talk-audio', 'audio', '20261015 範例講座：只有聲音', TALK_COURSE, TALK_COURSE_TITLE, [-2], '2026-10-15')
    for n in (1, 2, 3):
        entry(shelf, f'club-{n}', 'video', f'第 {n} 次聚會', 'club', '讀書會', [n], f'2026-11-0{n}')

    # 第二種排法：一門課一個資料夾，章節清單列出每一堂（00:00:00 表示還沒上架）
    course = courses / 'sat-範例課程'
    course.mkdir(exist_ok=True)
    (course / '章節清單.md').write_text(
        '## 第一章 開始\n- 1-1 認識介面｜00:01:15\n- 1-2 第一次播放｜00:01:15\n'
        '## 第二章 進階\n- 2-1 下載到手機｜00:01:15\n- 2-2 還沒上架｜00:00:00\n', encoding='utf-8')
    for number in ('1-1', '1-2', '2-1'):
        video(course / '影片' / f'{number}.mp4')
    (course / '字幕').mkdir(exist_ok=True)
    subtitles(course / '字幕' / '1-1.zh.vtt', ['這是第一堂。', '左邊是課程清單。'])
    print(f'範例資料放在 {root.resolve()}')


def _put_json(url: str, payload: bytes, opener) -> dict:
    request = urllib.request.Request(
        url,
        data=payload,
        method='PUT',
        headers={'Content-Type': 'application/json'},
    )
    with opener(request) as response:
        return json.loads(response.read().decode('utf-8'))


def seed(base_url: str, opener=urllib.request.urlopen):
    """對已啟動的課架伺服器送入三則範例備註與一張範例學習卡。"""
    base = base_url.rstrip('/')
    now_ms = int(time.time() * 1000)
    sample_notes = [
        {
            'id': 'sample-note-1',
            'video': TALK_ID,
            'course': TALK_COURSE,
            'scope': 'time',
            'at': 12,
            'part_title': '',
            'text': '',
            'created_at': now_ms,
            'updated_at': now_ms,
            'deleted': False,
            'video_title': TALK_TITLE,
            'course_title': TALK_COURSE_TITLE,
        },
        {
            'id': 'sample-note-2',
            'video': TALK_ID,
            'course': TALK_COURSE,
            'scope': 'time',
            'at': 35,
            'part_title': '',
            'text': '這裡是範例備註，點時間就可以跳回這個位置。',
            'created_at': now_ms,
            'updated_at': now_ms,
            'deleted': False,
            'video_title': TALK_TITLE,
            'course_title': TALK_COURSE_TITLE,
        },
        {
            'id': 'sample-note-3',
            'video': TALK_ID,
            'course': TALK_COURSE,
            'scope': 'part',
            'at': 30,
            'part_title': '重點',
            'text': '整段重點整理：備註也可以掛在整個段落上。',
            'created_at': now_ms,
            'updated_at': now_ms,
            'deleted': False,
            'video_title': TALK_TITLE,
            'course_title': TALK_COURSE_TITLE,
        },
    ]

    for note in sample_notes:
        body = json.dumps(note, ensure_ascii=False).encode('utf-8')
        _put_json(f"{base}/api/notes/{note['id']}", body, opener)
        kind = '書籤' if not note['text'] else ('整段備註' if note['scope'] == 'part' else '備註')
        print(f"已送入{kind}：{note['id']}（{TALK_ID} @ {note['at']}s）")

    card_bytes = SAMPLE_CARD.read_bytes()
    result = _put_json(f'{base}/api/agent-write/cards/{TALK_ID}', card_bytes, opener)
    print(f"已送入學習卡：{SAMPLE_CARD.name} → {TALK_ID}（version {result.get('version')}）")


def parse_args(argv: list[str] | None = None):
    parser = argparse.ArgumentParser(
        description='產生範例影片資料，並可選擇將範例備註與學習卡送入執行中的課架伺服器。'
                    ' / Generate sample media and optionally seed sample notes and a learning card.'
    )
    parser.add_argument('dest', nargs='?', default='media',
                        help='範例資料輸出目錄（預設 ./media）/ Output directory (default: ./media)')
    parser.add_argument('--seed', metavar='URL',
                        help='把三則範例備註與範例學習卡送入指定課架網址 / Seed sample notes and card into this server URL')
    parser.add_argument('--seed-only', action='store_true',
                        help='只執行 --seed，不重新產生範例影片 / Only seed notes and card without generating media')
    args = parser.parse_args(argv)
    if args.seed_only and not args.seed:
        parser.error('--seed-only requires --seed URL')
    return args


def main(argv: list[str] | None = None):
    args = parse_args(argv)
    if not args.seed_only:
        make_media(Path(args.dest))
    if args.seed:
        seed(args.seed)


if __name__ == '__main__':
    main()
