import json
import sqlite3
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from shelf.app import create_app
from shelf.store import Store


def note(**changes):
    return dict(id='note_001', video='first', course='talks', scope='time', at=12.5,
                part_title='', text='', created_at=1000, updated_at=2000, deleted=False,
                video_title='Example video', course_title='Example course', **changes)


def put(client, data):
    return client.put('/api/notes/' + quote(data['id'], safe=''), json=data)


def test_put_and_list(client):
    data = note()
    response = put(client, data)
    assert response.status_code == 200
    saved = dict(data, shot='none', shot_error='')
    assert response.json() == {'applied': True, 'note': saved}
    assert client.get('/api/notes').json() == {'notes': [saved]}
    assert saved['deleted'] is False
    assert client.app.state.store.note(data['id']) == saved
    client.app.state.store.set_shot(data['id'], 'failed', 'audio')
    data['updated_at'] += 1
    assert put(client, data).json()['note']['shot_error'] == 'audio'
    data.update(updated_at=2002, shot='ok', shot_error='spoofed', orphan=True)
    saved = put(client, data).json()['note']
    assert saved['shot'] == 'failed'
    assert saved['shot_error'] == 'audio'
    assert 'orphan' not in saved


def test_older_update_ignored(client):
    data = note()
    put(client, data)
    for timestamp in (1999, 2000):
        stale = dict(data, updated_at=timestamp, text='old')
        result = put(client, stale).json()
        assert result['applied'] is False
        assert result['note']['text'] == ''


def test_deleted_not_revived(client, library):
    data = note()
    put(client, data)
    deleted = dict(data, deleted=True, updated_at=3000)
    assert put(client, deleted).json()['note']['deleted'] is True
    with sqlite3.connect(library['state'] / 'library.db') as db:
        assert db.execute('SELECT deleted, typeof(updated_at), typeof(created_at) FROM notes').fetchone() == (
            1, 'integer', 'integer')
    assert put(client, data).json()['applied'] is False
    assert client.get('/api/notes').json() == {'notes': []}


@pytest.mark.parametrize('bad', ['short', 'a' * 65, 'bad.id_01', 'bad id_01', 'abcdefgh\n'])
def test_bad_id_422(client, bad):
    assert put(client, dict(note(), id=bad)).status_code == 422


def test_orphan_kept_and_flagged(client):
    data = dict(note(), video='missing')
    assert put(client, data).status_code == 200
    assert client.get('/api/notes').json()['notes'][0]['orphan'] is True
    assert client.get('/api/notes?video=missing').json()['notes'][0]['id'] == data['id']


def test_filter_by_course(client):
    put(client, note())
    put(client, dict(note(), id='note_002', course='other', created_at=3000))
    assert [n['id'] for n in client.get('/api/notes').json()['notes']] == ['note_002', 'note_001']
    assert [n['id'] for n in client.get('/api/notes?course=talks').json()['notes']] == ['note_001']
    assert client.get('/api/notes?video=second&course=talks').json()['notes'] == []
    assert len(client.get('/api/notes?limit=1').json()['notes']) == 1


@pytest.mark.parametrize('limit', [0, 1001, 'abc'])
def test_invalid_limit(client, limit):
    assert client.get(f'/api/notes?limit={limit}').status_code == 422


def test_default_and_maximum_limit(client):
    for index in range(501):
        client.app.state.store.put_note(dict(note(), id=f'note_{index:04d}', created_at=index))
    assert len(client.get('/api/notes').json()['notes']) == 500
    assert len(client.get('/api/notes?limit=1000').json()['notes']) == 501


def test_invalid_body(client):
    for changes in ({'scope': 'other'}, {'at': -1}, {'updated_at': 1.5},
                    {'created_at': '1000'}, {'id': 'different'}):
        assert client.put('/api/notes/note_001', json=dict(note(), **changes)).status_code == 422


def test_migration_idempotent(library):
    # Existing pre-migration state must retain its data.
    with sqlite3.connect(library['state'] / 'library.db') as db:
        db.execute('CREATE TABLE favorites (id TEXT PRIMARY KEY, at REAL NOT NULL)')
        db.execute("INSERT INTO favorites VALUES ('first', 123)")
    for _ in range(2):
        with TestClient(create_app()) as client:
            client.app.state.store.migrate()
            assert client.app.state.store.favorites() == {'first': 123}
    with sqlite3.connect(library['state'] / 'library.db') as db:
        assert db.execute('PRAGMA user_version').fetchone()[0] == 1
        tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert {'notes', 'cards', 'card_answers'} <= tables


def test_purge_deleted_after_30_days(library, monkeypatch):
    now = 1800000000
    monkeypatch.setattr('shelf.app.time.time', lambda: now)
    cutoff = (now - 30 * 86400) * 1000
    store = Store(library['state'])
    shots = library['state'] / 'shots'
    shots.mkdir()
    for ident, deleted, updated in [('old_note', True, cutoff - 1),
                                     ('boundary', True, cutoff),
                                     ('live_note', False, cutoff - 1)]:
        store.put_note(dict(note(), id=ident, deleted=deleted, updated_at=updated))
        (shots / f'{ident}.jpg').write_bytes(b'example')
    store.close()
    with TestClient(create_app()) as client:
        assert client.app.state.store.note('old_note') is None
        assert not (shots / 'old_note.jpg').exists()
        for ident in ('boundary', 'live_note'):
            assert client.app.state.store.note(ident) is not None
            assert (shots / f'{ident}.jpg').exists()
        assert client.app.state.store.purge_deleted(cutoff) == []


def test_video_detail_has_card_false(client):
    assert client.get('/api/videos/first').json()['has_card'] is False
    client.app.state.store.put_card('first', 'Example', '{}')
    assert client.get('/api/videos/first').json()['has_card'] is True
    assert 'has_card' not in client.get('/api/courses/talks').json()['chapters'][0]['videos'][0]


def test_card_and_answer_store(library):
    store = Store(library['state'])
    try:
        assert store.card('first') is None
        assert store.answers('first') == {}
        assert store.put_card('first', 'Example', json.dumps({'title': 'Example'})) == 1
        card = store.card('first')
        assert card['title'] == 'Example'
        assert json.loads(card['data']) == {'title': 'Example'}
        assert isinstance(card['imported_at'], int)
        assert store.put_answer('first', 'prompt', 'new', 2000) is True
        store.put_grade('first', 'prompt', 'Feedback', 3000)
        assert store.put_answer('first', 'prompt', 'old', 1000) is False
        assert store.put_answer('first', 'prompt', 'equal', 2000) is False
        assert store.put_card('first', 'Replacement', '{}') == 2
        assert store.card('first')['version'] == 2
        assert store.answers('first')['prompt'] == dict(answer='new', answer_at=2000,
                                                       grade='Feedback', grade_at=3000)
        assert store.put_answer('first', 'prompt', 'revision', 4000) is True
        assert store.answers('first')['prompt']['grade'] == 'Feedback'
        store.put_grade('first', 'unanswered', 'Hint', 5000)
        assert store.answers('first')['unanswered'] == dict(answer='', answer_at=0,
                                                          grade='Hint', grade_at=5000)
    finally:
        store.close()


def test_moving_note_resets_shot_and_keeps_created_at(client):
    data = note()
    put(client, data)
    client.app.state.store.set_shot(data['id'], 'ok', '')
    saved = put(client, dict(data, updated_at=2001, text='同一點')).json()['note']
    assert saved['shot'] == 'ok'
    saved = put(client, dict(data, updated_at=2002, at=99, created_at=5)).json()['note']
    assert (saved['shot'], saved['created_at']) == ('none', 1000)


def test_delete_wins_over_newer_edit(client):
    data = note()
    put(client, dict(data, deleted=True, updated_at=3000))
    result = put(client, dict(data, updated_at=4000, text='另一台的編輯')).json()
    assert result['applied'] is False and result['note']['deleted'] is True
    assert client.get('/api/notes').json()['notes'] == []
    assert client.get('/api/notes?include_deleted=1').json()['notes'][0]['deleted'] is True


def test_older_delete_wins_over_newer_edit_and_clears_shot(client):
    data = dict(note(), updated_at=5000, text='較新的編輯')
    put(client, data)
    client.app.state.store.set_shot(data['id'], 'failed', 'ffmpeg')
    older_delete = dict(data, deleted=True, updated_at=3000, text='舊刪除')
    result = put(client, older_delete).json()
    assert result['applied'] is True
    assert result['note']['deleted'] is True
    assert result['note']['updated_at'] == 5000
    assert result['note']['shot'] == 'none'
    assert result['note']['shot_error'] == ''
    # Subsequent edit cannot revive the deleted note.
    revive = put(client, dict(data, deleted=False, updated_at=9000, text='嘗試救回')).json()
    assert revive['applied'] is False and revive['note']['deleted'] is True
    assert client.get('/api/notes').json()['notes'] == []


def test_empty_video_and_course_treated_as_omitted(client):
    put(client, dict(note(), id='note_001', video='first', course='talks'))
    put(client, dict(note(), id='note_002', video='second', course='other', created_at=2000))
    assert len(client.get('/api/notes?video=&course=').json()['notes']) == 2
    assert len(client.get('/api/notes?video=').json()['notes']) == 2
    assert len(client.get('/api/notes?course=').json()['notes']) == 2


@pytest.mark.parametrize('field', ['text', 'part_title', 'video_title', 'course_title', 'video', 'course'])
def test_note_nul_422(client, field):
    assert put(client, dict(note(), **{field: 'ok\x00bad'})).status_code == 422


def test_note_max_length_422(client):
    assert put(client, dict(note(), id='note_len_t', text='x' * 100_000)).status_code == 200
    assert put(client, dict(note(), id='note_len_t2', text='x' * 100_001)).status_code == 422
    for field in ('video', 'course', 'part_title', 'video_title', 'course_title'):
        assert put(client, dict(note(), id=f'ok_{field}', **{field: 'a' * 500})).status_code == 200
        assert put(client, dict(note(), id=f'bad_{field}', **{field: 'a' * 501})).status_code == 422


def test_huge_timestamp_422(client):
    assert put(client, dict(note(), updated_at=2**63)).status_code == 422
    assert put(client, dict(note(), created_at=4102444800001)).status_code == 422
    assert put(client, dict(note(), updated_at=4102444800001)).status_code == 422
    assert put(client, dict(note(), created_at=4102444800000, updated_at=4102444800000)).status_code == 200


@pytest.mark.parametrize('field', ['text', 'part_title', 'video_title', 'course_title', 'video', 'course'])
def test_note_unpaired_surrogate_422(client, field):
    payload = json.dumps(dict(note(), **{field: 'bad\ud800text'})).encode('ascii')
    response = client.put('/api/notes/note_001', content=payload,
                          headers={'content-type': 'application/json'})
    assert response.status_code == 422


def test_set_shot_conditional(library):
    store = Store(library['state'])
    try:
        store.put_note(note())
        assert store.set_shot('note_001', 'ok', '', video='wrong', at=12.5) is False
        assert store.set_shot('note_001', 'ok', '', video='first', at=99.0) is False
        assert store.note('note_001')['shot'] == 'none'
        assert store.set_shot('note_001', 'ok', '', video='first', at=12.5) is True
        assert store.note('note_001')['shot'] == 'ok'
        store.put_note(dict(note(), deleted=True, updated_at=3000))
        assert store.set_shot('note_001', 'failed', 'ffmpeg', video='first', at=12.5) is False
    finally:
        store.close()


def test_migration_keeps_existing_rows(tmp_path):
    conn = sqlite3.connect(tmp_path / 'library.db')
    conn.executescript('CREATE TABLE progress (id TEXT PRIMARY KEY, position REAL NOT NULL, '
                       'length REAL NOT NULL, watched_at REAL NOT NULL);'
                       "INSERT INTO progress VALUES ('a', 1, 2, 3);")
    conn.commit(); conn.close()
    store = Store(tmp_path)
    assert 'a' in store.progress() and store.notes(None, None, 10) == []
    store.close()
