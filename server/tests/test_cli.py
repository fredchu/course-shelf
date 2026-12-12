"""小指令對真的後台跑：在本機開一個 uvicorn，讓 skills/course-shelf/bin/course-shelf 去連。"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import threading
from urllib.request import Request, urlopen

import pytest

CLI = Path(__file__).resolve().parents[2] / 'skills' / 'course-shelf' / 'bin' / 'course-shelf'
CARDS_CLI = CLI.parents[2] / 'course-shelf-cards' / 'bin' / 'course-shelf-cards'


@pytest.fixture
def server(library):
    # 15 門名稱很長的課，讓「找不到」的課程清單超過 600 字
    for i in range(15):
        folder = library['shelf'] / f'c{i:02d}'
        folder.mkdir()
        (folder / 'meta.json').write_text(json.dumps({
            'id': f'c{i:02d}', 'kind': 'video', 'title': f'影片{i}', 'course': f'course-{i:02d}',
            'course_title': f'一門名稱相當長的示範課程第{i:02d}號', 'sort': [i], 'date': None}, ensure_ascii=False))
        (folder / 'video.mp4').write_bytes(b'x')
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    process = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'shelf.app:app', '--port', str(port)],
                               cwd=Path(__file__).resolve().parents[1],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    url = f'http://127.0.0.1:{port}'
    for _ in range(100):
        try:
            socket.create_connection(('127.0.0.1', port), timeout=0.1).close()
            break
        except OSError:
            time.sleep(0.05)
    yield url
    process.terminate()
    process.wait()


def run(url, *args, cli=CLI):
    env = dict(os.environ, COURSE_SHELF_URL=url, XDG_CONFIG_HOME='/nonexistent')
    return subprocess.run(['sh', str(cli), *args], capture_output=True, text=True, env=env)


def api(url, path, body=None):
    request = Request(url + path, data=None if body is None else json.dumps(body).encode(),
                      headers={'Content-Type': 'application/json'},
                      method='GET' if body is None else 'PUT')
    with urlopen(request, timeout=5) as response:
        return json.load(response)


def test_cli_now_and_course(server):
    result = run(server, 'now')
    assert result.returncode == 0 and json.loads(result.stdout)['current'] is None
    result = run(server, 'course', '講座')
    assert result.returncode == 0 and json.loads(result.stdout)['course']['id'] == 'talks'


def test_cli_ambiguous_course_lists_every_course(server):
    result = run(server, 'course', '示範課程')
    assert result.returncode == 4
    assert '一門名稱相當長的示範課程第14號' in result.stderr and 'course-14' in result.stderr


def test_cli_notes_default_and_filters(server):
    for i in range(12):
        note = dict(id=f'note_{i:03d}', video='first' if i % 2 else 'second',
                    course='talks', scope='time', at=10, part_title='', text='',
                    created_at=i + 1, updated_at=i + 1, deleted=False,
                    video_title='示範影片', course_title='講座')
        api(server, '/api/notes/' + note['id'], note)
    result = run(server, 'notes')
    assert result.returncode == 0, result.stderr
    assert len(json.loads(result.stdout)['notes']) == 10
    result = run(server, 'notes', '--video', 'first', '2')
    assert result.returncode == 0, result.stderr
    notes = json.loads(result.stdout)['notes']
    assert len(notes) == 2 and all(n['video'] == 'first' for n in notes)
    result = run(server, 'notes', '--course', '講座', '200')
    assert result.returncode == 0, result.stderr
    assert len(json.loads(result.stdout)['notes']) == 12


@pytest.mark.parametrize('args', [
    ('nonsense',), ('0',), ('201',), ('-1',), ('1.5',), ('01',),
    ('--video',), ('--course',), ('--course', '',), ('--unknown', 'x'),
    ('--video', 'first', 'bad'), ('--video', 'first', '2', 'extra'),
    ('--course', '講座', '--video', 'first'),
])
def test_cli_notes_bad_args(args):
    # No server: malformed usage must be rejected before attempting a connection.
    assert run('http://127.0.0.1:1', 'notes', *args).returncode == 64


@pytest.fixture
def stub():
    requests = []
    jpeg = b'\xff\xd8\xff\x00sample\r\n\xff\xd9'

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            requests.append(self.path)
            if self.path == '/api/agent/shot/note_001.jpg':
                status, body = 200, jpeg
            elif self.path.startswith('/api/agent/notes?'):
                status, body = 200, b'{"notes": []}'
            elif self.path == '/api/agent/card/bad500':
                status, body = 500, b'\xff\xfe\nbad'
            else:
                status, body = 404, b'{"detail": "Screenshot not found"}'
            self.send_response(status)
            self.end_headers()
            self.wfile.write(body)

        def do_PUT(self):
            requests.append(self.path)
            length = int(self.headers.get('Content-Length', 0))
            if length:
                self.rfile.read(length)
            if self.path == '/api/agent-write/cards/bad400':
                status, body = 400, b'{"detail": "Bad request"}'
            elif self.path == '/api/agent-write/cards/bad500':
                status, body = 500, b'\xff\xfe\nbad'
            else:
                status, body = 501, b'Not Implemented'
            self.send_response(status)
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    httpd = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield f'http://127.0.0.1:{httpd.server_port}', requests, jpeg
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join()


def test_cli_notes_query_encoding(stub):
    url, requests, _ = stub
    assert run(url, 'notes').returncode == 0
    assert requests[-1] == '/api/agent/notes?limit=10'
    assert run(url, 'notes', '--course', 'A & B/講座', '1').returncode == 0
    from urllib.parse import parse_qs, urlsplit
    assert parse_qs(urlsplit(requests[-1]).query) == {'course': ['A & B/講座'], 'limit': ['1']}


def test_cli_shot_download_and_missing(stub, tmp_path):
    url, requests, jpeg = stub
    output = tmp_path / 'a screenshot.jpg'
    result = run(url, 'shot', 'note_001', str(output))
    assert result.returncode == 0 and result.stdout == '', result.stderr
    assert requests[-1] == '/api/agent/shot/note_001.jpg'
    assert output.read_bytes() == jpeg
    result = run(url, 'shot', 'missing_1', str(output))
    assert result.returncode == 4
    assert output.read_bytes() == jpeg  # A 404 must not overwrite a previous image.
    count = len(requests)
    for bad in ('short', '../note_001', 'x' * 65, 'bad id!!'):
        assert run(url, 'shot', bad, str(output)).returncode == 4
    assert len(requests) == count


def test_cli_card_missing(server):
    result = run(server, 'card', 'first')
    assert result.returncode == 4 and 'Card not found' in result.stderr


def test_cards_import_and_invalid(server, tmp_path):
    file = tmp_path / 'card.json'
    card = dict(format='course-shelf-card/1', title='示範卡', segments=[
        dict(id='s1', start=0, end=60, title='開頭', questions=['重點是什麼？'])])
    file.write_text(json.dumps(card), encoding='utf-8')
    result = run(server, 'import', 'first', str(file), cli=CARDS_CLI)
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == {'version': 1}
    result = run(server, 'card', 'first')
    assert result.returncode == 0 and json.loads(result.stdout)['card'] == card
    file.write_text('{}')
    result = run(server, 'import', 'first', str(file), cli=CARDS_CLI)
    assert result.returncode == 4 and 'format must be course-shelf-card/1' in result.stderr
    file.write_text('{broken')
    result = run(server, 'import', 'first', str(file), cli=CARDS_CLI)
    assert result.returncode == 4 and 'Card must be valid JSON' in result.stderr


@pytest.mark.parametrize('grade', [
    '引文 "quoted" \\ path\n第二行\n\n',
    ''.join(chr(i) for i in range(1, 32)) + '"\\繁體中文',
    '',
])
def test_cards_grade_exact_roundtrip(server, tmp_path, grade):
    api(server, '/api/agent-write/cards/first', dict(
        format='course-shelf-card/1', title='Card', segments=[
            dict(id='s1', start=0, end=60, title='Start', questions=[])]))
    api(server, '/api/cards/first/answers/s1', dict(answer='我的答案', answer_at=1000))
    file = tmp_path / 'grade.md'
    file.write_bytes(grade.encode('utf-8'))
    result = run(server, 'grade', 'first', 's1', str(file), cli=CARDS_CLI)
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == {'ok': True}
    result = run(server, 'card', 'first')
    assert result.returncode == 0, result.stderr
    answer = json.loads(result.stdout)['answers']['s1']
    assert answer['grade'] == grade and answer['answer'] == '我的答案'


@pytest.mark.parametrize('cli', [CLI, CARDS_CLI])
def test_cli_config_and_env_precedence(stub, tmp_path, cli):
    url, _, _ = stub
    config = tmp_path / 'course-shelf' / 'agent.env'
    config.parent.mkdir()
    marker = tmp_path / 'must-not-exist'
    config.write_text(f'IGNORED=$(touch {marker})\nCOURSE_SHELF_URL="{url}" # comment\n')
    env = dict(os.environ, XDG_CONFIG_HOME=str(tmp_path))
    env.pop('COURSE_SHELF_URL', None)
    args = ['notes'] if cli == CLI else ['import', 'first', str(config)]
    result = subprocess.run(['sh', str(cli), *args], capture_output=True, text=True, env=env)
    # The stub has no PUT handler, but receiving HTTP 501 confirms config was used.
    assert result.returncode == (0 if cli == CLI else 5), result.stderr
    assert not marker.exists()
    env['COURSE_SHELF_URL'] = 'http://127.0.0.1:1'
    result = subprocess.run(['sh', str(cli), *args], capture_output=True, text=True, env=env)
    assert result.returncode == 2


def test_cards_grade_nul_rejected(server, tmp_path):
    api(server, '/api/agent-write/cards/first', dict(
        format='course-shelf-card/1', title='Card', segments=[
            dict(id='s1', start=0, end=60, title='Start', questions=[])]))
    file = tmp_path / 'nul.md'
    file.write_bytes(b'ok\x00bad')
    result = run(server, 'grade', 'first', 's1', str(file), cli=CARDS_CLI)
    assert result.returncode == 4


def test_cli_http_400_and_invalid_utf8_errors(stub, tmp_path):
    url, _, _ = stub
    file = tmp_path / 'card.json'
    file.write_text('{}')
    result = run(url, 'import', 'bad400', str(file), cli=CARDS_CLI)
    assert result.returncode == 4 and 'Bad request' in result.stderr

    env = dict(os.environ, COURSE_SHELF_URL=url, XDG_CONFIG_HOME='/nonexistent')
    res_cards = subprocess.run(['sh', str(CARDS_CLI), 'import', 'bad500', str(file)], capture_output=True, env=env)
    assert res_cards.returncode == 5 and b'Illegal byte sequence' not in res_cards.stderr

    res_read = subprocess.run(['sh', str(CLI), 'card', 'bad500'], capture_output=True, env=env)
    assert res_read.returncode == 5 and b'Illegal byte sequence' not in res_read.stderr
