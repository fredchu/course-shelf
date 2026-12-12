import asyncio
import copy
import json
from pathlib import Path

from fastapi import HTTPException
import pytest

from shelf.cards import read_card, validate_card


def card():
    return dict(format='course-shelf-card/1', title='測試卡', segments=[
        dict(id='s1', start=0, end=25, title='觀察', questions=['看到什麼？'],
             beats=[dict(at=5, text='看色條')], hint='注意順序')], exercises=[
        dict(id='practice', title='練習', body='比較畫面', questions=[])])


def test_validate_card_sample_ok():
    sample = json.loads((Path(__file__).parents[2] / 'docs/examples/sample-card.json').read_text())
    assert validate_card(sample) is None
    assert len(sample['segments']) == 3 and len(sample['exercises']) == 1
    assert [(s['start'], s['end']) for s in sample['segments']] == [(0, 25), (25, 50), (50, 75)]


@pytest.mark.parametrize('path,value,error', [
    (('format',), None, 'format'),
    (('title',), ' ', 'title'),
    (('segments',), [], 'segments'),
    (('segments', 0, 'id'), 'bad.id', 'segments[0].id'),
    (('segments', 0, 'id'), 's1\n', 'segments[0].id'),
    (('segments', 0, 'start'), True, 'segments[0].start'),
    (('segments', 0, 'start'), -1, 'segments[0].start'),
    (('segments', 0, 'end'), 0, 'segments[0].end'),
    (('segments', 0, 'end'), float('inf'), 'segments[0].end'),
    (('segments', 0, 'questions'), [1], 'segments[0].questions'),
    (('segments', 0, 'beats'), {}, 'segments[0].beats'),
    (('segments', 0, 'beats'), [dict(at=-1, text='x')], 'segments[0].beats[0].at'),
    (('segments', 0, 'beats'), [dict(at=1, text=False)], 'segments[0].beats[0].text'),
    (('segments', 0, 'hint'), None, 'segments[0].hint'),
    (('exercises', 0, 'id'), 's1', 'exercises[0].id'),
    (('exercises', 0, 'body'), None, 'exercises[0].body'),
    (('notes_md',), 3, 'notes_md'),
])
def test_validate_card_errors(path, value, error):
    data = card()
    target = data
    for key in path[:-1]:
        target = target[key]
    target[path[-1]] = value
    assert error in validate_card(data)


def test_validate_missing_and_wrong_shapes():
    assert validate_card(None)
    data = card()
    del data['format']
    assert 'format' in validate_card(data)
    data = card()
    data['segments'].append(copy.deepcopy(data['segments'][0]))
    assert 'segments[1].id' in validate_card(data)
    for key in ('id', 'start', 'end', 'title', 'questions'):
        data = card()
        del data['segments'][0][key]
        assert f'segments[0].{key}' in validate_card(data)
    for section in ('segments', 'exercises'):
        data = card()
        data[section] = [None]
        assert f'{section}[0]' in validate_card(data)


def test_put_card_versions(client):
    assert client.get('/api/cards/first').status_code == 404
    assert client.get('/api/agent/card/first').status_code == 404
    assert client.put('/api/agent-write/cards/missing', json=card()).status_code == 404
    for version in (1, 2):
        assert client.put('/api/agent-write/cards/first', json=card()).json() == {'version': version}
    expected = dict(card=card(), version=2, answers={})
    assert client.get('/api/cards/first').json() == expected
    assert client.get('/api/agent/card/first').json() == expected
    assert client.get('/api/videos/first').json()['has_card'] is True
    assert client.app.state.store.card('first')['title'] == card()['title']
    assert client.put('/api/agent-write/cards/first', json={}).status_code == 422
    assert client.app.state.store.card('first')['version'] == 2


def test_agent_read_only_for_cards(client):
    assert client.put('/api/agent/cards/first', json=card()).status_code == 405
    assert client.put('/api/agent/cards/first/grades/s1', json=dict(grade='x')).status_code == 405


def test_card_body_size_and_invalid_json(client):
    raw = json.dumps(card()).encode()
    limit = 1024 * 1024
    assert client.put('/api/agent-write/cards/first', content=raw + b' ' * (limit - len(raw))).status_code == 200
    response = client.put('/api/agent-write/cards/first', content=raw + b' ' * (limit + 1 - len(raw)))
    assert response.status_code == 422 and '1 MB' in response.json()['detail']
    for raw in (b'{', b'\xff', b'null'):
        assert client.put('/api/agent-write/cards/first', content=raw).status_code == 422
    assert client.app.state.store.card('first')['version'] == 1


def test_card_answer_grade_unpaired_surrogate_422(client):
    bad_card = card()
    bad_card['title'] = 'bad\ud800card'
    assert client.put('/api/agent-write/cards/first',
                      content=json.dumps(bad_card).encode('ascii'),
                      headers={'content-type': 'application/json'}).status_code == 422
    assert client.put('/api/agent-write/cards/first', json=card()).status_code == 200
    assert client.put('/api/cards/first/answers/s1',
                      content=json.dumps(dict(answer='bad\ud800ans', answer_at=1000)).encode('ascii'),
                      headers={'content-type': 'application/json'}).status_code == 422
    assert client.put('/api/agent-write/cards/first/grades/s1',
                      content=json.dumps(dict(grade='bad\ud800grade')).encode('ascii'),
                      headers={'content-type': 'application/json'}).status_code == 422


def test_answer_newer_wins(client):
    path = '/api/cards/first/answers/s1'
    assert client.put(path, json=dict(answer='x', answer_at=0)).status_code == 404
    client.put('/api/agent-write/cards/first', json=card())
    assert client.put(path, json=dict(answer='new', answer_at=2000)).json() == {'applied': True}
    for at in (1000, 2000):
        assert client.put(path, json=dict(answer='old', answer_at=at)).json() == {'applied': False}
    assert client.get('/api/cards/first').json()['answers']['s1']['answer'] == 'new'
    for value in (-1, 4102444800001, 2**53 + 1, True, 1.5, '1000'):
        assert client.put(path, json=dict(answer='x', answer_at=value)).status_code == 422
    assert client.put(path, json=dict(answer=1, answer_at=3000)).status_code == 422
    assert client.put('/api/cards/first/answers/bad.id', json=dict(answer='', answer_at=0)).status_code == 422
    assert client.put(path, json=dict(answer='', answer_at=4102444800000)).status_code == 200
    assert client.put('/api/cards/first/answers/practice', json=dict(answer='ok', answer_at=1)).status_code == 200


def test_answers_survive_new_version_and_stale_flag(client):
    client.put('/api/agent-write/cards/first', json=card())
    client.put('/api/cards/first/answers/s1', json=dict(answer='留下', answer_at=1))
    client.put('/api/agent-write/cards/first/grades/s1', json=dict(grade='回饋'))
    data = card()
    data['segments'][0]['id'] = 's2'
    client.put('/api/agent-write/cards/first', json=data)
    answers = client.get('/api/cards/first').json()['answers']
    assert answers['s1']['stale'] is True and answers['s1']['answer'] == '留下'
    assert answers['s1']['grade'] == '回饋'
    # Offline answers for prompts not in the current card are still accepted when the video has a card,
    # and appear as stale in GET /api/cards/{vid}.
    assert client.put('/api/cards/first/answers/old', json=dict(answer='舊題', answer_at=2)).json() == {'applied': True}
    assert client.put('/api/cards/first/answers/s1', json=dict(answer='離線更新', answer_at=2)).json() == {'applied': True}
    answers = client.get('/api/cards/first').json()['answers']
    assert answers['old']['stale'] is True and answers['old']['answer'] == '舊題'
    assert answers['s1']['stale'] is True and answers['s1']['answer'] == '離線更新'
    assert client.put('/api/cards/second/answers/old', json=dict(answer='無卡', answer_at=2)).status_code == 404
    client.put('/api/agent-write/cards/first', json=card())
    assert client.get('/api/agent/card/first').json()['answers']['s1']['stale'] is False


def test_grade_requires_prompt_in_card(client, monkeypatch):
    path = '/api/agent-write/cards/first/grades/'
    assert client.put(path + 's1', json=dict(grade='x')).status_code == 404
    client.put('/api/agent-write/cards/first', json=card())
    assert client.put(path + 'missing', json=dict(grade='x')).status_code == 404
    assert client.put(path + 'bad.id', json=dict(grade='x')).status_code == 422
    assert client.put(path + 's1', json=dict(grade=2)).status_code == 422
    monkeypatch.setattr('shelf.agent.time.time', lambda: 1234.5)
    for prompt in ('s1', 'practice'):
        assert client.put(path + prompt, json=dict(grade='建議')).json() == {'ok': True}
        answer = client.get('/api/cards/first').json()['answers'][prompt]
        assert answer == dict(answer='', answer_at=0, grade='建議', grade_at=1234500, stale=False)


def test_answer_and_grade_nul_and_length_422(client):
    client.put('/api/agent-write/cards/first', json=card())
    assert client.put('/api/cards/first/answers/s1', json=dict(answer='a\x00b', answer_at=1)).status_code == 422
    assert client.put('/api/agent-write/cards/first/grades/s1', json=dict(grade='a\x00b')).status_code == 422
    assert client.put('/api/cards/first/answers/s1', json=dict(answer='x' * 100_000, answer_at=2)).status_code == 200
    assert client.put('/api/cards/first/answers/s1', json=dict(answer='x' * 100_001, answer_at=3)).status_code == 422
    assert client.put('/api/agent-write/cards/first/grades/s1', json=dict(grade='y' * 100_000)).status_code == 200
    assert client.put('/api/agent-write/cards/first/grades/s1', json=dict(grade='y' * 100_001)).status_code == 422


def test_read_card_rejects_early_on_content_length_and_streams_limit():
    class EarlyRequest:
        headers = {'content-length': str(1024 * 1024 + 1)}

        async def stream(self):
            raise AssertionError('stream should not be read when Content-Length exceeds 1 MiB')
            yield b''  # pragma: no cover

    with pytest.raises(HTTPException) as exc:
        asyncio.run(read_card(EarlyRequest()))
    assert exc.value.status_code == 422

    consumed = 0

    class StreamRequest:
        headers = {}

        async def stream(self):
            nonlocal consumed
            for _ in range(10):
                consumed += 1
                yield b'x' * (512 * 1024)

    with pytest.raises(HTTPException) as exc:
        asyncio.run(read_card(StreamRequest()))
    assert exc.value.status_code == 422
    assert consumed == 3
