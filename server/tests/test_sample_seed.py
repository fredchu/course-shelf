import importlib.util
from io import BytesIO
import json
from pathlib import Path
import urllib.error
from urllib.parse import urlsplit

from fastapi.testclient import TestClient

from shelf.app import create_app

REPO_ROOT = Path(__file__).resolve().parents[2]
MAKE_SAMPLE_PATH = REPO_ROOT / 'scripts' / 'make_sample.py'
SAMPLE_CARD_PATH = REPO_ROOT / 'docs' / 'examples' / 'sample-card.json'


def _load_make_sample():
    spec = importlib.util.spec_from_file_location('make_sample', MAKE_SAMPLE_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class _ResponseAdapter:
    def __init__(self, status: int, content: bytes):
        self.status = status
        self._content = content

    def read(self) -> bytes:
        return self._content

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


def _testclient_opener(client: TestClient):
    def opener(request):
        parts = urlsplit(request.full_url)
        target = parts.path + (f'?{parts.query}' if parts.query else '')
        headers = dict(request.header_items())
        response = client.request(
            request.get_method(),
            target,
            content=request.data,
            headers=headers,
        )
        if response.status_code >= 400:
            raise urllib.error.HTTPError(
                request.full_url,
                response.status_code,
                response.reason_phrase,
                response.headers,
                BytesIO(response.content),
            )
        return _ResponseAdapter(response.status_code, response.content)

    return opener


def test_make_sample_seed(library, capsys):
    folder = library['shelf'] / 'talk-opening'
    folder.mkdir()
    (folder / 'meta.json').write_text(json.dumps({
        'id': 'talk-opening',
        'kind': 'video',
        'title': '20261001 範例講座：開場',
        'course': 'talks',
        'course_title': '講座',
        'sort': [-1],
        'date': '2026-10-01',
        'duration': 75.0,
    }, ensure_ascii=False), encoding='utf-8')
    (folder / 'video.mp4').write_bytes(bytes(range(100)))
    (folder / 'parts.json').write_text(json.dumps([
        {'start': 0, 'title': '開場'},
        {'start': 30, 'title': '重點'},
        {'start': 60, 'title': '結語'},
    ], ensure_ascii=False), encoding='utf-8')

    make_sample = _load_make_sample()

    with TestClient(create_app()) as client:
        make_sample.seed('http://testserver', opener=_testclient_opener(client))

        notes_resp = client.get('/api/notes', params={'video': 'talk-opening'})
        assert notes_resp.status_code == 200
        notes = {n['id']: n for n in notes_resp.json()['notes']}
        assert set(notes) == {'sample-note-1', 'sample-note-2', 'sample-note-3'}

        assert notes['sample-note-1']['scope'] == 'time'
        assert notes['sample-note-1']['at'] == 12
        assert notes['sample-note-1']['text'] == ''

        assert notes['sample-note-2']['scope'] == 'time'
        assert notes['sample-note-2']['at'] == 35
        assert notes['sample-note-2']['text'].strip()

        assert notes['sample-note-3']['scope'] == 'part'
        assert notes['sample-note-3']['at'] == 30
        assert notes['sample-note-3']['part_title'] == '重點'
        assert notes['sample-note-3']['text'].strip()

        for note in notes.values():
            assert note['course'] == 'talks'
            assert not note.get('orphan')

        card_resp = client.get('/api/cards/talk-opening')
        assert card_resp.status_code == 200
        card_body = card_resp.json()
        assert card_body['version'] == 1
        assert card_body['card'] == json.loads(SAMPLE_CARD_PATH.read_text(encoding='utf-8'))

    out = capsys.readouterr().out
    assert 'sample-note-1' in out
    assert 'sample-note-2' in out
    assert 'sample-note-3' in out
    assert 'sample-card.json' in out
