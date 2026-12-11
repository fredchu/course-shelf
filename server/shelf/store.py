"""SQLite state; the lock covers each complete transaction."""
from dataclasses import asdict
import json
from pathlib import Path
import sqlite3
import threading
import time

from .catalog import Catalog, Course, Video


class Store:
    def __init__(self, state: Path):
        state.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(state / 'library.db', check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.executescript('''
            CREATE TABLE IF NOT EXISTS progress (
                id TEXT PRIMARY KEY, position REAL NOT NULL,
                length REAL NOT NULL, watched_at REAL NOT NULL);
            CREATE TABLE IF NOT EXISTS views (
                id TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (id, day));
            CREATE TABLE IF NOT EXISTS catalog (
                id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS shelved (id TEXT PRIMARY KEY, at REAL NOT NULL);
            CREATE TABLE IF NOT EXISTS favorites (id TEXT PRIMARY KEY, at REAL NOT NULL);
        ''')
        self._conn.commit()

    def close(self):
        with self._lock:
            self._conn.close()

    def progress(self):
        with self._lock:
            return {row['id']: dict(row) for row in self._conn.execute('SELECT * FROM progress')}

    def set_progress(self, vid: str, position: float, length: float, watched_at: float) -> bool:
        with self._lock, self._conn:
            cursor = self._conn.execute('''
                INSERT INTO progress(id, position, length, watched_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET position=excluded.position,
                    length=excluded.length, watched_at=excluded.watched_at
                WHERE excluded.watched_at > progress.watched_at
            ''', (vid, position, length, watched_at))
            # 日期章：哪幾天看過這支（台北時間），晚到的舊進度也照樣記那天
            day = time.strftime('%Y-%m-%d', time.localtime(watched_at))
            self._conn.execute('INSERT OR IGNORE INTO views(id, day) VALUES (?, ?)', (vid, day))
            return cursor.rowcount == 1

    def stamps(self) -> dict[str, list[str]]:
        with self._lock:
            rows = self._conn.execute('SELECT id, day FROM views ORDER BY day').fetchall()
        out: dict[str, list[str]] = {}
        for row in rows:
            out.setdefault(row['id'], []).append(row['day'])
        return out

    def record_shelved(self, catalog: Catalog, now: float):
        """記下每支影片第一次出現在目錄的時間（首頁「新上架」用）。
        檔案時間不可靠：課架的影片同步、重轉時整個重寫。所以第一次建表時，已經在架上的都算舊的（0）；
        只有直接讀線上課程資料夾的 sat 課不會被重寫，用影片檔的時間。之後新出現的記當下時間。"""
        with self._lock, self._conn:
            seen = {row['id'] for row in self._conn.execute('SELECT id FROM shelved')}
            rows = []
            for vid, video in catalog.videos.items():
                if vid in seen:
                    continue
                if seen:
                    at = now
                else:
                    try:
                        at = video.file.stat().st_mtime if video.course.startswith('sat-') else 0
                    except OSError:
                        at = 0
                rows.append((vid, at))
            self._conn.executemany('INSERT OR IGNORE INTO shelved(id, at) VALUES (?, ?)', rows)

    def shelved(self) -> dict[str, float]:
        with self._lock:
            return {row['id']: row['at'] for row in self._conn.execute('SELECT * FROM shelved')}

    def favorites(self) -> dict[str, float]:
        with self._lock:
            return {row['id']: row['at'] for row in self._conn.execute('SELECT * FROM favorites')}

    def set_favorite(self, vid: str, on: bool, now: float):
        with self._lock, self._conn:
            if on:
                self._conn.execute('INSERT OR IGNORE INTO favorites(id, at) VALUES (?, ?)', (vid, now))
            else:
                self._conn.execute('DELETE FROM favorites WHERE id=?', (vid,))

    def save_catalog(self, catalog: Catalog):
        data = json.dumps(asdict(catalog), default=str, ensure_ascii=False)
        with self._lock, self._conn:
            self._conn.execute('INSERT INTO catalog(id, data) VALUES (1, ?) '
                               'ON CONFLICT(id) DO UPDATE SET data=excluded.data', (data,))

    def load_catalog(self) -> Catalog:
        with self._lock:
            row = self._conn.execute('SELECT data FROM catalog WHERE id=1').fetchone()
        if row is None:
            return Catalog()
        data = json.loads(row['data'])
        videos = {}
        for vid, fields in data['videos'].items():
            for name in ('file', 'small', 'sub', 'handout', 'sound', 'parts'):
                if fields.get(name) is not None:
                    fields[name] = Path(fields[name])
            fields['sort'] = tuple(fields['sort'])
            videos[vid] = Video(**fields)
        courses = [Course(c['id'], c['title'], c['group'],
                          [(title, ids) for title, ids in c['chapters']]) for c in data['courses']]
        return Catalog(videos, courses)
