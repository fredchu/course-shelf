from datetime import datetime
import json

import pytest
from fastapi.testclient import TestClient

from shelf.app import create_app


def note(**changes):
    return dict(dict(id='note_001', video='first', course='talks', scope='time', at=100,
                     part_title='', text='', created_at=1000, updated_at=2000, deleted=False,
                     video_title='影片快照', course_title='課程快照'), **changes)


@pytest.fixture
def agent(library):
    (library['shelf'] / 'first' / 'sub.vtt').write_text('WEBVTT\n\n' + '\n\n'.join(
        f'00:{s // 60:02d}:{s % 60:02d}.000 --> 00:{s // 60:02d}:{s % 60 + 1:02d}.000\n話{s}'
        for s in (39, 40, 100, 129, 130)))
    (library['shelf'] / 'first' / 'parts.json').write_text(json.dumps([
        dict(start=0, title='開頭'), dict(start=90, title='觀察')]))
    with TestClient(create_app()) as client:
        yield client


def test_agent_notes_latest_with_context(agent, monkeypatch):
    store = agent.app.state.store
    store.put_note(note())
    store.put_note(note(id='note_002', created_at=3000, text='我的觀察', scope='part'))
    store.put_note(note(id='note_003', created_at=4000, deleted=True))
    store.set_shot('note_002', 'ok', '')
    import shelf.agent as module
    original = module.parse_vtt
    parsed = []
    def parse(text):
        parsed.append(text)
        return original(text)
    monkeypatch.setattr(module, 'parse_vtt', parse)
    response = agent.get('/api/agent/notes').json()
    assert len(parsed) == 1
    assert [n['id'] for n in response['notes']] == ['note_002', 'note_001']
    latest, bookmark = response['notes']
    assert set(latest) == {'id', 'video', 'video_title', 'course', 'course_title', 'clock', 'at',
                           'scope', 'part', 'text', 'is_bookmark', 'shot_url', 'context',
                           'context_note', 'created_at'}
    assert latest['part'] == dict(number=2, title='觀察')
    assert latest['video_title'] == '影片快照' and latest['course_title'] == '課程快照'
    assert latest['clock'] == '0:01:40' and latest['scope'] == 'part'
    assert latest['shot_url'] == '/api/agent/shot/note_002.jpg' and not latest['is_bookmark']
    assert bookmark['is_bookmark'] and bookmark['shot_url'] is None
    assert latest['context_note'] is None
    assert '話40' in latest['context'] and '話129' in latest['context']
    assert '話39' not in latest['context'] and '話130' not in latest['context']
    assert datetime.fromisoformat(latest['created_at']).timestamp() == 3
    assert '/api/agent/notes' in response['help'] and '/api/agent/card/' in response['help']
    assert len(agent.get('/api/agent/notes?limit=1').json()['notes']) == 1
    assert agent.get('/api/agent/notes?video=second').json()['notes'] == []


def test_agent_notes_no_sub_note(agent):
    agent.app.state.store.put_note(note(video='second'))
    result = agent.get('/api/agent/notes').json()['notes'][0]
    assert result['context_note'] == 'no_sub' and result['context'] == '' and result['part'] is None


def test_agent_notes_orphan(agent):
    agent.app.state.store.put_note(note(video='gone'))
    result = agent.get('/api/agent/notes?course=講座').json()['notes'][0]
    assert result['context_note'] == 'orphan' and result['context'] == '' and result['part'] is None
    assert result['video_title'] == '影片快照'


def test_agent_notes_course_ambiguous_404(library):
    folder = library['shelf'] / 'other'
    folder.mkdir()
    (folder / 'meta.json').write_text(json.dumps(dict(
        id='other', kind='video', title='其他', course='talks2', course_title='講座二', sort=[1])))
    (folder / 'video.mp4').write_bytes(b'x')
    with TestClient(create_app()) as client:
        client.app.state.store.put_note(note(video='gone'))
        for query in ('講', 'missing'):
            result = client.get('/api/agent/notes', params=dict(course=query))
            assert result.status_code == 404 and len(result.json()['detail']['courses']) == 2
        for query in ('talks', '講座', 'TALKS'):
            assert len(client.get('/api/agent/notes', params=dict(course=query)).json()['notes']) == 1
        assert client.get('/api/agent/notes?course=talks2').json()['notes'] == []


def test_agent_notes_limits(agent):
    for index in range(201):
        agent.app.state.store.put_note(note(id=f'note_{index:04d}', created_at=index))
    assert len(agent.get('/api/agent/notes').json()['notes']) == 10
    assert len(agent.get('/api/agent/notes?limit=200').json()['notes']) == 200
    for value in ('0', '201', 'abc'):
        assert agent.get('/api/agent/notes?limit=' + value).status_code == 422


def test_agent_notes_overflow_created_at_is_none(agent):
    agent.app.state.store.put_note(note(id='note_huge', created_at=2**53))
    response = agent.get('/api/agent/notes')
    assert response.status_code == 200
    assert response.json()['notes'][0]['created_at'] is None


def test_agent_notes_part_fallback_when_no_ranges(agent):
    agent.app.state.store.put_note(note(id='note_sec', video='second', part_title='段落快照', created_at=2000))
    agent.app.state.store.put_note(note(id='note_orp', video='gone', part_title='孤兒段落', created_at=1000))
    notes = agent.get('/api/agent/notes').json()['notes']
    assert notes[0]['part'] == {'number': None, 'title': '段落快照'}
    assert notes[1]['part'] == {'number': None, 'title': '孤兒段落'}


def test_agent_notes_part_scope_keeps_stored_part_title(agent):
    agent.app.state.store.put_note(note(id='note_old', scope='part', at=100, part_title='舊段落名稱', created_at=2000))
    agent.app.state.store.put_note(note(id='note_same', scope='part', at=100, part_title='觀察', created_at=1000))
    notes = agent.get('/api/agent/notes').json()['notes']
    assert notes[0]['part'] == {'number': None, 'title': '舊段落名稱'}
    assert notes[1]['part'] == {'number': 2, 'title': '觀察'}


def test_agent_notes_orphan_course_fallback_and_empty_filters(agent):
    agent.app.state.store.put_note(note(id='note_orp', video='gone', course='retired-course', created_at=2000))
    agent.app.state.store.put_note(note(id='note_live', video='first', course='talks', created_at=1000))
    res = agent.get('/api/agent/notes?course=retired-course')
    assert res.status_code == 200
    assert [n['id'] for n in res.json()['notes']] == ['note_orp']
    assert agent.get('/api/agent/notes?course=no-such-course').status_code == 404
    assert len(agent.get('/api/agent/notes?video=&course=').json()['notes']) == 2


def test_agent_shot_route(agent, library):
    store = agent.app.state.store
    store.put_note(note(id='note_shot'))
    folder = library['state'] / 'shots'
    folder.mkdir(exist_ok=True)
    (folder / 'note_shot.jpg').write_bytes(b'\xff\xd8jpeg')
    store.set_shot('note_shot', 'ok', '')
    ok = agent.get('/api/agent/shot/note_shot.jpg')
    assert ok.status_code == 200 and ok.content == b'\xff\xd8jpeg'
    assert ok.headers['content-type'] == 'image/jpeg'
    assert agent.get('/api/agent/shot/missing_1.jpg').status_code == 404
    assert agent.get('/api/agent/shot/bad.id.jpg').status_code == 422
    store.put_note(note(id='note_shot', deleted=True, updated_at=3000))
    assert agent.get('/api/agent/shot/note_shot.jpg').status_code == 404
