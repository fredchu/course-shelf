"""Learning card validation and browser answer routes."""
import json
import re

from fastapi import HTTPException, Request
from pydantic import BaseModel, Field, StrictStr

PROMPT_ID = re.compile(r'[A-Za-z0-9_-]{1,32}')
MAX_TIMESTAMP_MS = 4102444800000  # 2100-01-01T00:00:00Z
MAX_TEXT_LEN = 100_000
MAX_CARD_BYTES = 1024 * 1024


def validate_card(data) -> str | None:
    # ponytail: One format uses direct validation; add schema models when another version is needed.
    if not isinstance(data, dict):
        return 'card must be an object'
    if data.get('format') != 'course-shelf-card/1':
        return 'format must be course-shelf-card/1'
    if not isinstance(data.get('title'), str) or not data['title'].strip():
        return 'title must be a non-empty string'
    if not isinstance(data.get('segments'), list) or not data['segments']:
        return 'segments must be a non-empty array'
    if 'exercises' in data and not isinstance(data['exercises'], list):
        return 'exercises must be an array'
    ids = set()
    for section in ('segments', 'exercises'):
        for index, item in enumerate(data.get(section, [])):
            path = f'{section}[{index}]'
            if not isinstance(item, dict):
                return f'{path} must be an object'
            ident = item.get('id')
            if not isinstance(ident, str) or not PROMPT_ID.fullmatch(ident):
                return f'{path}.id must match [A-Za-z0-9_-] (1-32 characters)'
            if ident in ids:
                return f'{path}.id must be unique across the card'
            ids.add(ident)
            if not isinstance(item.get('title'), str) or not item['title'].strip():
                return f'{path}.title must be a non-empty string'
            questions = item.get('questions')
            if not isinstance(questions, list) or any(not isinstance(q, str) for q in questions):
                return f'{path}.questions must be an array of strings'
            if section == 'exercises':
                if not isinstance(item.get('body'), str):
                    return f'{path}.body must be a string'
                continue
            for field in ('start', 'end'):
                value = item.get(field)
                if type(value) not in (int, float) or not 0 <= value < float('inf'):
                    return f'{path}.{field} must be a finite number >= 0'
            if item['end'] <= item['start']:
                return f'{path}.end must be greater than start'
            if 'hint' in item and not isinstance(item['hint'], str):
                return f'{path}.hint must be a string'
            if 'beats' in item:
                if not isinstance(item['beats'], list):
                    return f'{path}.beats must be an array'
                for number, beat in enumerate(item['beats']):
                    where = f'{path}.beats[{number}]'
                    if not isinstance(beat, dict):
                        return f'{where} must be an object'
                    at = beat.get('at')
                    if type(at) not in (int, float) or not 0 <= at < float('inf'):
                        return f'{where}.at must be a finite number >= 0'
                    if not isinstance(beat.get('text'), str):
                        return f'{where}.text must be a string'
    if 'notes_md' in data and not isinstance(data['notes_md'], str):
        return 'notes_md must be a string'
    return None


def prompt_ids(card):
    return {item['id'] for section in ('segments', 'exercises') for item in card.get(section, [])}


def card_data(store, vid):
    row = store.card(vid)
    if row is None:
        raise HTTPException(404, 'Card not found')
    card = json.loads(row['data'])
    ids = prompt_ids(card)
    answers = {prompt: dict(answer, stale=prompt not in ids) for prompt, answer in store.answers(vid).items()}
    return dict(card=card, version=row['version'], answers=answers)


def require_prompt_id(prompt):
    if not PROMPT_ID.fullmatch(prompt):
        raise HTTPException(422, 'prompt must match [A-Za-z0-9_-] (1-32 characters)')


async def read_card(request: Request):
    content_length = request.headers.get('content-length')
    if content_length is not None:
        try:
            if int(content_length) > MAX_CARD_BYTES:
                raise HTTPException(422, 'Card request body must not exceed 1 MB')
        except ValueError:
            pass
    chunks = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_CARD_BYTES:
            raise HTTPException(422, 'Card request body must not exceed 1 MB')
        chunks.append(chunk)
    raw = b''.join(chunks)
    try:
        data = json.loads(raw)
    except (ValueError, UnicodeError, RecursionError) as exc:
        raise HTTPException(422, 'Card must be valid JSON') from exc
    error = validate_card(data)
    if error:
        raise HTTPException(422, error)
    try:
        json.dumps(data, ensure_ascii=False).encode('utf-8')
    except UnicodeEncodeError as exc:
        raise HTTPException(422, 'Card contains invalid Unicode characters') from exc
    return data


def require_utf8(value: str) -> None:
    if '\x00' in value:
        raise HTTPException(422, 'Text must not contain NUL characters')
    if len(value) > MAX_TEXT_LEN:
        raise HTTPException(422, f'Text must not exceed {MAX_TEXT_LEN} characters')
    try:
        value.encode('utf-8')
    except UnicodeEncodeError as exc:
        raise HTTPException(422, 'Text contains invalid Unicode characters') from exc


class AnswerIn(BaseModel):
    answer: StrictStr
    answer_at: int = Field(strict=True, ge=0, le=MAX_TIMESTAMP_MS)


def add_card_routes(app, *, require_video):
    @app.get('/api/cards/{vid}')
    def get_card(vid: str):
        return card_data(app.state.store, vid)

    @app.put('/api/cards/{vid}/answers/{prompt}')
    def put_answer(vid: str, prompt: str, body: AnswerIn):
        require_prompt_id(prompt)
        require_utf8(body.answer)
        if app.state.store.card(vid) is None:
            raise HTTPException(404, 'Card not found')
        return dict(applied=app.state.store.put_answer(vid, prompt, body.answer, body.answer_at))
