import json

import pytest


@pytest.fixture
def library(tmp_path, monkeypatch):
    paths = {name: tmp_path / name for name in ('shelf', 'courses', 'state', 'dist')}
    for name, path in paths.items():
        path.mkdir()
        monkeypatch.setenv({'shelf': 'SHELF_DIR', 'courses': 'COURSES_DIR',
                            'state': 'SHELF_STATE', 'dist': 'SHELF_DIST'}[name], str(path))
    for vid, title, kind, number in [
        ('first', '同學Q&A 20260602', 'video', 1),
        ('second', '下一堂', 'video', 2),
        ('audio', '音檔', 'audio', 3),
    ]:
        folder = paths['shelf'] / vid
        folder.mkdir()
        (folder / 'meta.json').write_text(json.dumps({
            'id': vid, 'kind': kind, 'title': title, 'course': 'talks',
            'course_title': '講座', 'sort': [number], 'date': None,
            'has_sub': vid == 'first',
        }))
        (folder / ('video.mp4' if kind == 'video' else 'audio.m4a')).write_bytes(bytes(range(100)))
    (paths['shelf'] / 'first' / 'sub.vtt').write_text('WEBVTT\n\n')
    (paths['shelf'] / 'first' / 'sound.m4a').write_bytes(b'sound')
    return paths


@pytest.fixture
def client(library):
    from fastapi.testclient import TestClient
    from shelf.app import create_app

    with TestClient(create_app()) as client:
        yield client
