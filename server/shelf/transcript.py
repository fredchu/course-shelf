"""字幕與段落的純函式：給 AI 助手介面把字幕整理成好讀的文字。"""
import re

TIME = re.compile(r'(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})')
TAG = re.compile(r'<[^>]*>')


def clock(sec: float) -> str:
    sec = int(sec)
    return f'{sec // 3600}:{sec // 60 % 60:02d}:{sec % 60:02d}'


def _seconds(match: re.Match) -> float:
    hours, minutes, seconds, millis = match.groups()
    return int(hours or 0) * 3600 + int(minutes) * 60 + int(seconds) + int(millis) / 1000


def parse_vtt(text: str) -> list[tuple[float, float, str]]:
    """每個 cue 轉成 (開始秒, 結束秒, 文字)；多行用空白接起來，去掉 <c> 之類的標記。"""
    cues = []
    for block in re.split(r'\n\s*\n', text.replace('\r\n', '\n')):
        lines = block.strip('﻿').strip().split('\n')
        for i, line in enumerate(lines):
            if '-->' not in line:
                continue
            matches = list(TIME.finditer(line))
            if len(matches) < 2:
                break
            words = ' '.join(TAG.sub('', t).strip() for t in lines[i + 1:])
            if words.strip():
                cues.append((_seconds(matches[0]), _seconds(matches[1]), words.strip()))
            break
    return cues


def merge_lines(cues, start: float = 0, end: float | None = None, every: float = 30) -> list[str]:
    """大約每 every 秒併成一行，行首標這行第一句的時間；連續重複的句子只留一次。"""
    lines: list[tuple[float, list[str]]] = []
    previous = None
    for cue_start, _, words in cues:
        if cue_start < start or (end is not None and cue_start >= end):
            continue
        if words == previous:
            continue
        previous = words
        if not lines or cue_start >= lines[-1][0] + every:
            lines.append((cue_start, [words]))
        else:
            lines[-1][1].append(words)
    return [f'[{clock(at)}] ' + ' '.join(words) for at, words in lines]


def part_at(parts: list[dict], position: float) -> int | None:
    """跟播放頁一樣：最後一個開始時間不晚於目前位置（容許 0.5 秒）的段落。"""
    if not parts:
        return None
    index = 0
    while index + 1 < len(parts) and parts[index + 1]['start'] <= position + 0.5:
        index += 1
    return index


def part_ranges(parts: list[dict], length: float | None) -> list[dict]:
    last = length if length and length > 0 else None
    return [dict(n=i, number=i + 1, title=p['title'], start=p['start'],
                 end=parts[i + 1]['start'] if i + 1 < len(parts) else last)
            for i, p in enumerate(parts)]
