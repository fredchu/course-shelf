"""給 AI 助手的課程、備註與學習卡介面。"""
from datetime import datetime
import json
import time

from fastapi import HTTPException, Query, Request
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, StrictStr

from .cards import card_data, prompt_ids, read_card, require_prompt_id, require_utf8
from .transcript import clock, merge_lines, parse_vtt, part_at, part_ranges

BEFORE, AFTER = 180, 60
HELP = ('/api/agent/text/<id>?part=<n> 取整支或某段字幕；/api/agent/video/<id> 取段落與上下堂；'
        '/api/agent/search?q=<字詞> 找影片；/api/agent/course?c=<課程 id 或名稱> 列整門課；'
        '/api/agent/notes?video=&course=&limit= 讀影片備註；/api/agent/card/<id> 讀學習卡與答案')


class GradeIn(BaseModel):
    grade: StrictStr


def _iso_ms(ms):
    try:
        return datetime.fromtimestamp(ms / 1000).astimezone().isoformat(timespec='milliseconds')
    except (ValueError, OverflowError, OSError):
        return None


def _hms(text):
    try:
        h, m, s = (int(x) for x in text.split(':'))
        return h * 3600 + m * 60 + s
    except (AttributeError, ValueError):
        return None


def add_agent_routes(app, *, video_out, require_video, require_course, load_progress, read_parts) -> None:
    def summary(catalog, video, progress):
        out = video_out(catalog, video, progress)
        at = out['watched_at']
        length = out['length'] if out['length'] > 0 else _hms(video.duration_hint)
        return dict(
            id=out['id'], title=out['title'], course=out['course'], course_title=out['course_title'],
            chapter=out['chapter'], length=length, position=out['position'], clock=clock(out['position']),
            done=out['done'],
            watched_at=datetime.fromtimestamp(at).astimezone().isoformat(timespec='seconds') if at else None,
            ago_sec=int(time.time() - at) if at else None,
            has_sub=out['has_sub'], has_handout=out['has_handout'], parts_count=len(read_parts(video)),
        )

    def cues_of(video):
        if video.sub is None or not video.sub.is_file():
            return None
        return parse_vtt(video.sub.read_text(encoding='utf-8', errors='replace'))

    @app.get('/api/agent/now')
    def now(recent: int = Query(5, ge=1, le=20)):
        catalog, progress = app.state.catalog, load_progress()
        watched = sorted((p for vid, p in progress.items() if vid in catalog.videos and p.get('watched_at')),
                         key=lambda p: p['watched_at'], reverse=True)
        items = [summary(catalog, catalog.videos[p['id']], progress) for p in watched[:recent]]
        context, note, current = '', None, None
        if items:
            video = catalog.videos[items[0]['id']]
            current = dict(items[0])
            ranges = part_ranges(read_parts(video), current['length'])
            index = part_at(ranges, current['position'])
            current['part'] = ranges[index] if index is not None else None
            cues = cues_of(video)
            if cues is None:
                note = 'no_sub'
            else:
                position = current['position']
                context = '\n'.join(merge_lines(cues, max(0, position - BEFORE), position + AFTER))
        return dict(current=current, context=context, context_note=note, recent=items, help=HELP)

    @app.get('/api/agent/text/{vid}')
    def text(vid: str, part: int | None = Query(None, ge=0)):
        video = require_video(app.state.catalog, vid)
        cues = cues_of(video)
        if cues is None:
            raise HTTPException(404, 'This video has no subtitles')
        ranges = part_ranges(read_parts(video), None)
        if part is not None and part >= len(ranges):
            raise HTTPException(404, 'Part not found')
        if not ranges:
            return PlainTextResponse('\n'.join(merge_lines(cues)))
        out = []
        for r in ranges if part is None else [ranges[part]]:
            out.append(f"## {r['number']}. {r['title']}（{clock(r['start'])}）")
            out.extend(merge_lines(cues, r['start'], r['end']))
            out.append('')
        if part is None and ranges[0]['start'] > 0:
            out = merge_lines(cues, 0, ranges[0]['start']) + [''] + out
        return PlainTextResponse('\n'.join(out).rstrip() + '\n')

    @app.get('/api/agent/video/{vid}')
    def video_detail(vid: str):
        catalog, progress = app.state.catalog, load_progress()
        video = require_video(catalog, vid)
        out = summary(catalog, video, progress)
        course = require_course(catalog, video.course)
        ids = [i for _, chapter_ids in course.chapters for i in chapter_ids]
        index = ids.index(vid)
        prev = dict(id=ids[index - 1], title=catalog.videos[ids[index - 1]].title) if index else None
        following = ids[index + 1] if index + 1 < len(ids) else None
        return dict(out, parts=part_ranges(read_parts(video), out['length']),
                    stamps=progress.get(vid, {}).get('stamps', []),
                    prev=prev, next=dict(id=following, title=catalog.videos[following].title) if following else None)

    def order(catalog):
        return {vid: i for i, vid in enumerate(
            vid for course in catalog.courses for _, ids in course.chapters for vid in ids)}

    @app.get('/api/agent/search')
    def search(q: str = Query(..., min_length=1)):
        catalog, progress = app.state.catalog, load_progress()
        key = q.casefold()
        rank = order(catalog)
        hits = [v for v in catalog.videos.values()
                if any(key in (text or '').casefold()
                       for text in (v.title, require_course(catalog, v.course).title, v.chapter))]
        at = lambda v: progress.get(v.id, {}).get('watched_at', 0)
        hits.sort(key=lambda v: (0, -at(v)) if at(v) else (1, rank.get(v.id, 0)))
        return dict(results=[summary(catalog, v, progress) for v in hits[:30]])

    def match_courses(catalog, name):
        key = name.casefold()
        found = [x for x in catalog.courses if key in (x.id.casefold(), x.title.casefold())]
        if not found:
            found = [x for x in catalog.courses if key in x.id.casefold() or key in x.title.casefold()]
        return found

    def resolve_course(catalog, name):
        found = match_courses(catalog, name)
        if len(found) != 1:
            raise HTTPException(404, dict(message='Course not found or ambiguous',
                                          courses=[dict(id=x.id, title=x.title) for x in catalog.courses]))
        return found[0]

    @app.get('/api/agent/course')
    def course(c: str = Query(..., min_length=1)):
        catalog, progress = app.state.catalog, load_progress()
        chosen, number, chapters = resolve_course(catalog, c), 0, []
        for title, ids in chosen.chapters:
            videos = []
            for i, vid in enumerate(ids, 1):
                number += 1
                videos.append(dict(summary(catalog, catalog.videos[vid], progress), number=number, number_in_chapter=i))
            chapters.append(dict(title=title, videos=videos))
        return dict(course=dict(id=chosen.id, title=chosen.title), chapters=chapters)

    @app.get('/api/agent/notes')
    def notes(video: str | None = None, course: str | None = None,
              limit: int = Query(10, ge=1, le=200)):
        video = video or None
        course = course or None
        catalog = app.state.catalog
        if course is not None:
            found = match_courses(catalog, course)
            if len(found) == 1:
                course_id = found[0].id
            elif not found and app.state.store.notes(None, course, 1):
                course_id = course
            else:
                raise HTTPException(404, dict(message='Course not found or ambiguous',
                                              courses=[dict(id=x.id, title=x.title) for x in catalog.courses]))
        else:
            course_id = None
        cached, out = {}, []
        for note in app.state.store.notes(video, course_id, limit):
            vid = note['video']
            if vid not in cached:
                source = catalog.videos.get(vid)
                cached[vid] = (cues_of(source), part_ranges(read_parts(source), None)) if source else (None, [])
            cues, ranges = cached[vid]
            index = part_at(ranges, note['at'])
            if note['scope'] == 'part' and note['part_title']:
                number = ranges[index]['number'] if index is not None and ranges[index]['title'] == note['part_title'] else None
                part = {'number': number, 'title': note['part_title']}
            elif index is not None:
                part = {key: ranges[index][key] for key in ('number', 'title')}
            elif not ranges and note['part_title']:
                part = {'number': None, 'title': note['part_title']}
            else:
                part = None
            context_note = 'orphan' if vid not in catalog.videos else 'no_sub' if cues is None else None
            out.append(dict(
                id=note['id'], video=vid, video_title=note['video_title'], course=note['course'],
                course_title=note['course_title'], clock=clock(note['at']), at=note['at'], scope=note['scope'],
                part=part, text=note['text'], is_bookmark=not note['text'].strip(),
                shot_url=f"/api/agent/shot/{note['id']}.jpg" if note['shot'] == 'ok' else None,
                context='\n'.join(merge_lines(cues, max(0, note['at'] - 60), note['at'] + 30)) if cues else '',
                context_note=context_note,
                created_at=_iso_ms(note['created_at']),
            ))
        return dict(notes=out, help=HELP)

    @app.get('/api/agent/card/{vid}')
    def get_card(vid: str):
        return card_data(app.state.store, vid)

    @app.put('/api/agent-write/cards/{vid}')
    async def put_card(vid: str, request: Request):
        require_video(app.state.catalog, vid)
        data = await read_card(request)
        return dict(version=app.state.store.put_card(vid, data['title'], json.dumps(data, ensure_ascii=False)))

    @app.put('/api/agent-write/cards/{vid}/grades/{prompt}')
    def put_grade(vid: str, prompt: str, body: GradeIn):
        require_prompt_id(prompt)
        require_utf8(body.grade)
        data = card_data(app.state.store, vid)
        if prompt not in prompt_ids(data['card']):
            raise HTTPException(404, 'Prompt not found in current card')
        app.state.store.put_grade(vid, prompt, body.grade, int(time.time() * 1000))
        return dict(ok=True)
