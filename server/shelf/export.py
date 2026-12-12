"""Pure document renderers.

Groups contain title, notes, cues (parsed VTT), card (decoded JSON or None),
answers (keyed by prompt), and optional parts. Image callbacks take a note id
and return a relative path / bytes, or None when unavailable.
"""
import base64
from html import escape

from .transcript import clock, merge_lines


def _heading(note, group):
    title = note['part_title']
    if not title:
        for part in group.get('parts', []):
            if part['start'] <= note['at']:
                title = part['title']
    if note['scope'] == 'part':
        title = '整段：' + title
    return clock(note['at']) + (' · ' + title if title else '')


def _context(note, group):
    return merge_lines(group.get('cues', []), max(0, note['at'] - 60), note['at'] + 30)


def _grade_line(answer):
    grade = answer.get('grade', '')
    if not grade:
        return ''
    suffix = '（批改早於最新答案）' if answer.get('grade_at', 0) < answer.get('answer_at', 0) else ''
    return f'批改{suffix}：{grade}'


def _prompts(group):
    data = group.get('card') or {}
    for prompt in [*data.get('segments', []), *data.get('exercises', [])]:
        answer = group.get('answers', {}).get(prompt['id'], {})
        yield prompt, answer.get('answer') or '（未作答）', _grade_line(answer)


def _stale_answers(group):
    data = group.get('card') or {}
    current_ids = {prompt['id'] for prompt in [*data.get('segments', []), *data.get('exercises', [])]}
    for pid, answer in group.get('answers', {}).items():
        if answer.get('stale') or pid not in current_ids:
            yield pid, answer.get('answer') or '（未作答）', _grade_line(answer)


def notes_markdown(groups, *, subs, card, shot_path) -> str:
    lines = ['# 備註', '']
    for group in groups:
        lines += ['## ' + group['title'], '']
        for note in group['notes']:
            lines += ['### ' + _heading(note, group), '', note['text'] or '（書籤）', '']
            path = shot_path(note['id']) if note['shot'] == 'ok' else None
            if path:
                lines += [f'![]({path})', '']
            if subs:
                lines += ['> ' + line for line in _context(note, group)]
                lines.append('')
        if card and group.get('card'):
            lines += ['#### 學習卡', '']
            for prompt, answer, grade_line in _prompts(group):
                lines += ['##### ' + prompt['title'], '']
                if prompt.get('body'):
                    lines += [prompt['body'], '']
                if prompt['questions']:
                    lines += ['- ' + question for question in prompt['questions']]
                    lines.append('')
                lines += ['我的答案：' + answer, '']
                if grade_line:
                    lines += [grade_line, '']
            stale = list(_stale_answers(group))
            if stale:
                lines += ['##### 已不在新版卡', '']
                for pid, answer, grade_line in stale:
                    item = f'- {pid}：{answer}'
                    if grade_line:
                        item += '｜' + grade_line
                    lines.append(item)
                lines.append('')
    return '\n'.join(lines)


def notes_html(groups, *, subs, card, shot_bytes) -> str:
    # Do not interpret user Markdown as HTML: every text node is escaped.
    lines = ['<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">',
             '<title>備註</title><style>',
             'body{max-width:52rem;margin:2rem auto;padding:0 1rem;font:16px/1.7 sans-serif;color:#222}',
             'img{max-width:100%;height:auto}p,blockquote{white-space:pre-wrap;overflow-wrap:anywhere}',
             'blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:1rem;color:#555}',
             '@media print{body{max-width:none;margin:0}img{max-height:70vh}article{break-inside:avoid}h2,h3,h4,h5{break-after:avoid}}',
             '</style></head><body><h1>備註</h1>']
    for group in groups:
        lines.append('<section><h2>' + escape(group['title']) + '</h2>')
        for note in group['notes']:
            lines += ['<article><h3>' + escape(_heading(note, group)) + '</h3>',
                      '<p>' + escape(note['text'] or '（書籤）') + '</p>']
            image = shot_bytes(note['id']) if note['shot'] == 'ok' else None
            if image:
                lines.append('<img alt="" src="data:image/jpeg;base64,' + base64.b64encode(image).decode('ascii') + '">')
            if subs:
                context = _context(note, group)
                if context:
                    lines.append('<blockquote>' + escape('\n'.join(context)) + '</blockquote>')
            lines.append('</article>')
        if card and group.get('card'):
            lines.append('<h4>學習卡</h4>')
            for prompt, answer, grade_line in _prompts(group):
                lines.append('<h5>' + escape(prompt['title']) + '</h5>')
                if prompt.get('body'):
                    lines.append('<p>' + escape(prompt['body']) + '</p>')
                if prompt['questions']:
                    lines.append('<ul>')
                    lines += ['<li>' + escape(question) + '</li>' for question in prompt['questions']]
                    lines.append('</ul>')
                lines.append('<p>我的答案：' + escape(answer) + '</p>')
                if grade_line:
                    lines.append('<p>' + escape(grade_line) + '</p>')
            stale = list(_stale_answers(group))
            if stale:
                lines.append('<h5>已不在新版卡</h5><ul>')
                for pid, answer, grade_line in stale:
                    parts = [escape(pid) + '：' + escape(answer)]
                    if grade_line:
                        parts.append(escape(grade_line))
                    lines.append('<li>' + '｜'.join(parts) + '</li>')
                lines.append('</ul>')
        lines.append('</section>')
    return '\n'.join([*lines, '</body></html>'])
