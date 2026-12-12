"""Notes API; offline updates are accepted even for videos no longer in the catalog."""
from io import BytesIO
import json
from pathlib import Path as FilePath
import re
import subprocess
import threading
from typing import Annotated, Literal
from urllib.parse import quote
from zipfile import ZipFile, ZIP_DEFLATED

from fastapi import HTTPException, Path, Query
from pydantic import BaseModel, Field
from fastapi.responses import FileResponse, Response

from .export import notes_html, notes_markdown
from .transcript import parse_vtt


NoteId = Annotated[str, Field(pattern=r'^[A-Za-z0-9_-]{8,64}$')]


class NoteIn(BaseModel):
    id: NoteId
    video: str
    course: str
    scope: Literal['time', 'part']
    at: float = Field(ge=0, allow_inf_nan=False)
    part_title: str
    text: str
    # JavaScript 安全整數上限；超過會讓 SQLite 溢位變成 500，網頁會一直重送
    created_at: int = Field(strict=True, ge=0, le=2**53)
    updated_at: int = Field(strict=True, ge=0, le=2**53)
    deleted: bool
    video_title: str
    course_title: str


def add_note_routes(app, *, require_video, read_parts, state):
    shots = FilePath(state) / 'shots'
    shot_lock = threading.Lock()

    def shot_file(id):
        # Also validate stored ids before using them as archive / filesystem paths.
        if not re.fullmatch(r'[A-Za-z0-9_-]{8,64}', id):
            return None
        path = shots / f'{id}.jpg'
        return path if path.is_file() else None

    @app.post('/api/notes/{id}/shot')
    def take_shot(id: Annotated[str, Path(pattern=r'^[A-Za-z0-9_-]{8,64}$')]):
        with shot_lock:
            store = app.state.store
            note = store.note(id)
            if note is None or note['deleted']:
                raise HTTPException(404, 'Note not found')
            video = app.state.catalog.videos.get(note['video'])
            error = ''
            if video is None or not video.file.is_file():
                error = 'no_video'
            elif video.kind == 'audio':
                error = 'audio'
            else:
                temporary = shots / f'{id}.tmp.jpg'
                try:
                    shots.mkdir(parents=True, exist_ok=True)
                    temporary.unlink(missing_ok=True)
                    subprocess.run([
                        'ffmpeg', '-y', '-ss', f"{note['at']:.2f}", '-i', str(video.file),
                        '-frames:v', '1', '-vf', 'scale=1280:-2', str(temporary),
                    ], check=True, capture_output=True, timeout=60)
                    if not temporary.is_file() or not temporary.stat().st_size:
                        error = 'beyond_end'
                    else:
                        temporary.replace(shots / f'{id}.jpg')
                except (OSError, subprocess.SubprocessError):
                    error = 'ffmpeg'
                finally:
                    temporary.unlink(missing_ok=True)
            # An edit during ffmpeg must not attach an obsolete frame to a new time.
            current = store.note(id)
            if current is None or current['deleted']:
                raise HTTPException(404, 'Note not found')
            if (current['video'], current['at']) != (note['video'], note['at']):
                raise HTTPException(409, 'Note position changed; retry screenshot')
            status = 'failed' if error else 'ok'
            store.set_shot(id, status, error)
            return {'shot': status, 'shot_error': error}

    @app.get('/api/notes/shot/{id}.jpg')
    def get_shot(id: Annotated[str, Path(pattern=r'^[A-Za-z0-9_-]{8,64}$')]):
        note = app.state.store.note(id)
        path = shot_file(id)
        if note is None or note['deleted'] or note['shot'] != 'ok' or path is None:
            raise HTTPException(404, 'Screenshot not found')
        return FileResponse(path, media_type='image/jpeg', headers={'Cache-Control': 'no-cache'})

    def export_groups(video, course, subs, card):
        if bool(video) == bool(course):
            raise HTTPException(422, 'Specify exactly one of video or course')
        catalog, store = app.state.catalog, app.state.store
        # Export all notes, not the paginated list endpoint's default 500.
        notes = store.notes(video, course, 2**63 - 1)
        by_video = {}
        for note in notes:
            by_video.setdefault(note['video'], []).append(note)

        def group(vid, rows):
            item = catalog.videos.get(vid)
            result = dict(title=item.title if item else rows[0]['video_title'] + '（找不到原影片）',
                          notes=sorted(rows, key=lambda n: (n['at'], n['created_at'], n['id'])),
                          cues=[], card=None, answers={}, parts=read_parts(item) if item else [])
            if subs and item and item.sub and item.sub.is_file():
                result['cues'] = parse_vtt(item.sub.read_text(encoding='utf-8', errors='replace'))
            if card:
                stored = store.card(vid)
                if stored:
                    result['card'] = json.loads(stored['data'])
                    result['answers'] = store.answers(vid)
            return result

        if video:
            if video not in catalog.videos and not notes:
                raise HTTPException(404, 'Video not found')
            groups = [group(video, notes)]
            return groups[0]['title'], groups
        selected = next((c for c in catalog.courses if c.id == course), None)
        if selected is None and not notes:
            raise HTTPException(404, 'Course not found')
        groups = []
        if selected:
            for _, ids in selected.chapters:
                for vid in ids:
                    if vid in by_video and vid in catalog.videos:
                        groups.append(group(vid, by_video.pop(vid)))
        # Keep orphan notes together at the end, retaining their snapshot titles.
        orphans = [n for rows in by_video.values() for n in rows if n['video'] not in catalog.videos]
        if orphans:
            titles = list(dict.fromkeys(n['video_title'] + '（找不到原影片）' for n in orphans))
            groups.append(dict(title='、'.join(titles), notes=sorted(orphans, key=lambda n: (n['video'], n['at'])),
                               cues=[], card=None, answers={}))
        return selected.title if selected else notes[0]['course_title'], groups

    def export_response(extension, video, course, subs, card):
        title, groups = export_groups(video, course, subs, card)
        # Read once so Markdown references and zip members cannot diverge.
        images = {}
        for group in groups:
            for note in group['notes']:
                path = shot_file(note['id']) if note['shot'] == 'ok' else None
                if path:
                    try:
                        images[note['id']] = path.read_bytes()
                    except FileNotFoundError:
                        pass  # Purged concurrently.
        headers = {'Content-Disposition': "attachment; filename*=UTF-8''" + quote(title + '-備註.' + extension, safe='')}
        if extension == 'html':
            return Response(notes_html(groups, subs=subs, card=card, shot_bytes=images.get),
                            media_type='text/html', headers=headers)
        content = notes_markdown(groups, subs=subs, card=card,
                                 shot_path=lambda id: f'shots/{id}.jpg' if id in images else None)
        buffer = BytesIO()
        with ZipFile(buffer, 'w', ZIP_DEFLATED) as archive:
            archive.writestr('notes.md', content)
            for id, data in images.items():
                archive.writestr(f'shots/{id}.jpg', data)
        return Response(buffer.getvalue(), media_type='application/zip', headers=headers)

    @app.get('/api/notes/export.zip')
    def export_zip(video: str | None = None, course: str | None = None,
                   subs: bool = False, card: bool = False):
        return export_response('zip', video, course, subs, card)

    @app.get('/api/notes/export.html')
    def export_html(video: str | None = None, course: str | None = None,
                    subs: bool = False, card: bool = False):
        return export_response('html', video, course, subs, card)

    @app.get('/api/notes')
    def list_notes(video: str | None = None, course: str | None = None,
                   limit: Annotated[int, Query(ge=1, le=1000)] = 500, include_deleted: bool = False):
        # include_deleted：網頁合併用，讓別台裝置刪掉的備註也能同步刪掉
        catalog = app.state.catalog
        notes = app.state.store.notes(video, course, limit, include_deleted)
        for note in notes:
            if note['video'] not in catalog.videos:
                note['orphan'] = True
        return {'notes': notes}

    @app.put('/api/notes/{id}')
    def put_note(id: Annotated[str, Path(pattern=r'^[A-Za-z0-9_-]{8,64}$')], body: NoteIn):
        if id != body.id:
            raise HTTPException(422, 'Note id must match the URL')
        applied, note = app.state.store.put_note(body.model_dump())
        return {'applied': applied, 'note': note}
