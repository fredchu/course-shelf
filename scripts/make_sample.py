"""產生範例資料：幾支彩條測試片＋假字幕＋假段落，裝好就看得到畫面。

用法：python3 scripts/make_sample.py [目的地，預設 ./media]
需要 ffmpeg。會產生 media/shelf（每支影片一個資料夾）與 media/courses（章節清單排法）。
Make sample media (colour-bar test videos, subtitles, chapters) so a fresh install has something to show.
"""
import json
from pathlib import Path
import subprocess
import sys

SECONDS = 75  # 縮圖從第 60 秒截，片子要比 60 秒長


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


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else 'media')
    shelf, courses = root / 'shelf', root / 'courses'
    shelf.mkdir(parents=True, exist_ok=True)
    courses.mkdir(parents=True, exist_ok=True)

    # 第一種排法：每支影片一個資料夾。course 是 talks 的歸「講座」，其他同名的歸成一門課
    talk = entry(shelf, 'talk-opening', 'video', '20261001 範例講座：開場', 'talks', '講座', [-1], '2026-10-01')
    subtitles(talk / 'sub.vtt', ['大家好，這是範例字幕。', '字幕會跟著影片走。', '可以在設定裡關掉。'])
    (talk / 'parts.json').write_text(json.dumps(
        [{'start': 0, 'title': '開場'}, {'start': 30, 'title': '重點'}, {'start': 60, 'title': '結語'}],
        ensure_ascii=False) + '\n', encoding='utf-8')
    entry(shelf, 'talk-audio', 'audio', '20261015 範例講座：只有聲音', 'talks', '講座', [-2], '2026-10-15')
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


if __name__ == '__main__':
    main()
