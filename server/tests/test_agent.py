import json

import pytest
from fastapi.testclient import TestClient

SUB = 'WEBVTT\n\n' + '\n\n'.join(
    f'00:{s // 60:02d}:{s % 60:02d}.000 --> 00:{(s + 5) // 60:02d}:{(s + 5) % 60:02d}.000\n第{s}秒的話'
    for s in (0, 100, 200, 290)) + '\n'


@pytest.fixture
def agent(library):
    (library['shelf'] / 'first' / 'sub.vtt').write_text(SUB)
    (library['shelf'] / 'first' / 'parts.json').write_text(json.dumps(
        [{'start': 0, 'title': '開場'}, {'start': 200, 'title': '重點'}], ensure_ascii=False))
    from shelf.app import create_app

    with TestClient(create_app()) as client:
        yield client


def progress(client, vid='first', position=250, length=300, watched_at=200):
    return client.post(f'/api/progress/{vid}', json=dict(
        position=position, length=length, watched_at=watched_at))


def test_now_empty(agent):
    now = agent.get('/api/agent/now').json()
    assert now['current'] is None and now['context'] == '' and now['recent'] == []


def test_now_current_part_and_context(agent):
    progress(agent, 'second', position=10, watched_at=100)
    progress(agent)
    now = agent.get('/api/agent/now').json()
    current = now['current']
    assert current['id'] == 'first' and current['clock'] == '0:04:10'
    assert current['part']['title'] == '重點' and current['part']['number'] == 2
    assert current['ago_sec'] > 0 and current['watched_at'].startswith('1970-01-01')
    assert '[0:01:40]' in now['context'] and '[0:04:50]' in now['context']
    assert '[0:00:00]' not in now['context'] and now['context_note'] is None
    assert [v['id'] for v in now['recent']] == ['first', 'second']
    assert len(agent.get('/api/agent/now?recent=1').json()['recent']) == 1
    assert agent.get('/api/agent/now?recent=21').status_code == 422


def test_now_context_clipped(agent):
    progress(agent, position=30)
    assert agent.get('/api/agent/now').json()['context'].startswith('[0:00:00]')
    progress(agent, 'audio', position=5, watched_at=300)
    now = agent.get('/api/agent/now').json()
    assert now['current']['id'] == 'audio' and now['current']['part'] is None
    assert now['context'] == '' and now['context_note'] == 'no_sub'


def test_now_skips_missing_video(agent):
    progress(agent)
    agent.app.state.store.set_progress('ghost', 10, 100, 999)
    now = agent.get('/api/agent/now').json()
    assert now['current']['id'] == 'first' and 'ghost' not in [v['id'] for v in now['recent']]


def test_text_whole_and_part(agent):
    whole = agent.get('/api/agent/text/first')
    assert whole.headers['content-type'].startswith('text/plain')
    assert '## 1. 開場（0:00:00）' in whole.text and '## 2. 重點（0:03:20）' in whole.text
    assert whole.text.index('開場') < whole.text.index('[0:00:00]') < whole.text.index('重點')
    part = agent.get('/api/agent/text/first?part=1').text
    assert '開場' not in part and '[0:03:20]' in part and '[0:01:40]' not in part
    assert agent.get('/api/agent/text/first?part=5').status_code == 404
    assert agent.get('/api/agent/text/audio').status_code == 404
    assert agent.get('/api/agent/text/second').status_code == 404


def test_video_detail(agent):
    progress(agent)
    video = agent.get('/api/agent/video/first').json()
    assert video['parts'][-1]['end'] == 300 and video['parts_count'] == 2
    assert video['next'] == {'id': 'second', 'title': '下一堂'} and video['prev'] is None
    assert len(video['stamps']) == 1
    assert agent.get('/api/agent/video/nope').status_code == 404


def test_agent_rejects_post(agent):
    for path in ['/api/agent/now', '/api/agent/text/first', '/api/agent/video/first']:
        assert agent.post(path).status_code == 405
