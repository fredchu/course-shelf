"""Notes API; offline updates are accepted even for videos no longer in the catalog."""
from typing import Annotated, Literal

from fastapi import HTTPException, Path, Query
from pydantic import BaseModel, Field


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
