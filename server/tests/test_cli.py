"""小指令對真的後台跑：在本機開一個 uvicorn，讓 skills/course-shelf/bin/course-shelf 去連。"""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time

import pytest

CLI = Path(__file__).resolve().parents[2] / 'skills' / 'course-shelf' / 'bin' / 'course-shelf'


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


def run(url, *args):
    env = dict(os.environ, COURSE_SHELF_URL=url, XDG_CONFIG_HOME='/nonexistent')
    return subprocess.run(['sh', str(CLI), *args], capture_output=True, text=True, env=env)


def test_cli_now_and_course(server):
    result = run(server, 'now')
    assert result.returncode == 0 and json.loads(result.stdout)['current'] is None
    result = run(server, 'course', '講座')
    assert result.returncode == 0 and json.loads(result.stdout)['course']['id'] == 'talks'


def test_cli_ambiguous_course_lists_every_course(server):
    result = run(server, 'course', '示範課程')
    assert result.returncode == 4
    assert '一門名稱相當長的示範課程第14號' in result.stderr and 'course-14' in result.stderr
