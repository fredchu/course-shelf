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
        self.migrate()

    def migrate(self):
        """Apply missing schema versions atomically, preserving existing state."""
        with self._lock, self._conn:
            self._conn.execute('BEGIN IMMEDIATE')
            if self._conn.execute('PRAGMA user_version').fetchone()[0] < 1:
                self._conn.execute('''
                    CREATE TABLE notes (
                        id TEXT PRIMARY KEY, video TEXT NOT NULL, course TEXT NOT NULL,
                        scope TEXT NOT NULL, at REAL NOT NULL, part_title TEXT NOT NULL,
                        text TEXT NOT NULL, shot TEXT NOT NULL DEFAULT 'none',
                        shot_error TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
                        updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
                        video_title TEXT NOT NULL, course_title TEXT NOT NULL)
                ''')
                self._conn.execute('''
                    CREATE TABLE cards (
                        video TEXT PRIMARY KEY, title TEXT NOT NULL, data TEXT NOT NULL,
                        version INTEGER NOT NULL, imported_at INTEGER NOT NULL)
                ''')
                self._conn.execute('''
                    CREATE TABLE card_answers (
                        video TEXT NOT NULL, prompt TEXT NOT NULL,
                        answer TEXT NOT NULL DEFAULT '', answer_at INTEGER NOT NULL DEFAULT 0,
                        grade TEXT NOT NULL DEFAULT '', grade_at INTEGER NOT NULL DEFAULT 0,
                        PRIMARY KEY (video, prompt))
                ''')
                self._conn.execute('PRAGMA user_version = 1')

    @staticmethod
    def _note_dict(row):
        if row is None:
            return None
        result = dict(row)
        result['deleted'] = bool(result['deleted'])
        return result

    def put_note(self, note: dict) -> tuple[bool, dict]:
        # Screenshot metadata is server-owned and never overwritten by a client update.
        fields = ('id', 'video', 'course', 'scope', 'at', 'part_title', 'text',
                  'created_at', 'updated_at', 'deleted', 'video_title', 'course_title')
        # created_at 保留第一次的值；刪除優先（清截圖且保留較新的 updated_at）；換時間或影片時舊截圖作廢
        assignments = ', '.join(
            f'{name}=excluded.{name}' for name in fields if name not in ('id', 'created_at', 'updated_at')
        )
        assignments += (", updated_at=MAX(notes.updated_at, excluded.updated_at)"
                        ", shot=CASE WHEN excluded.deleted = 1 OR excluded.at != notes.at OR excluded.video != notes.video "
                        "THEN 'none' ELSE notes.shot END"
                        ", shot_error=CASE WHEN excluded.deleted = 1 OR excluded.at != notes.at OR excluded.video != notes.video "
                        "THEN '' ELSE notes.shot_error END")
        with self._lock, self._conn:
            cursor = self._conn.execute(f'''
                INSERT INTO notes ({', '.join(fields)}) VALUES ({', '.join('?' for _ in fields)})
                ON CONFLICT(id) DO UPDATE SET {assignments}
                WHERE notes.deleted = 0 AND (excluded.deleted = 1 OR excluded.updated_at > notes.updated_at)
            ''', tuple(note[name] for name in fields))
            row = self._conn.execute('SELECT * FROM notes WHERE id=?', (note['id'],)).fetchone()
            return cursor.rowcount == 1, self._note_dict(row)

    def notes(self, video: str | None, course: str | None, limit: int, include_deleted: bool = False) -> list[dict]:
        clauses, params = ([] if include_deleted else ['deleted=0']), []
        for field, value in (('video', video), ('course', course)):
            if value is not None:
                clauses.append(f'{field}=?')
                params.append(value)
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM notes WHERE {' AND '.join(clauses) or '1'} ORDER BY created_at DESC, id LIMIT ?",
                (*params, limit)).fetchall()
            return [self._note_dict(row) for row in rows]

    def note(self, id) -> dict | None:
        with self._lock:
            return self._note_dict(self._conn.execute('SELECT * FROM notes WHERE id=?', (id,)).fetchone())

    def set_shot(self, id, shot, error, video=None, at=None) -> bool:
        clauses, params = ['id=?', 'deleted=0'], [shot, error, id]
        if video is not None:
            clauses.append('video=?')
            params.append(video)
        if at is not None:
            clauses.append('at=?')
            params.append(at)
        with self._lock, self._conn:
            cursor = self._conn.execute(
                f"UPDATE notes SET shot=?, shot_error=? WHERE {' AND '.join(clauses)}",
                tuple(params),
            )
            return cursor.rowcount == 1

    def purge_deleted(self, before_ms: int) -> list[str]:
        with self._lock, self._conn:
            ids = [row['id'] for row in self._conn.execute(
                'SELECT id FROM notes WHERE deleted=1 AND updated_at < ?', (before_ms,))]
            self._conn.execute('DELETE FROM notes WHERE deleted=1 AND updated_at < ?', (before_ms,))
            return ids

    def card(self, video) -> dict | None:
        with self._lock:
            row = self._conn.execute('SELECT * FROM cards WHERE video=?', (video,)).fetchone()
            return dict(row) if row is not None else None

    def has_card(self, video) -> bool:
        with self._lock:
            return self._conn.execute('SELECT 1 FROM cards WHERE video=?', (video,)).fetchone() is not None

    def put_card(self, video, title, data_json) -> int:
        with self._lock, self._conn:
            self._conn.execute('''
                INSERT INTO cards(video, title, data, version, imported_at) VALUES (?, ?, ?, 1, ?)
                ON CONFLICT(video) DO UPDATE SET title=excluded.title, data=excluded.data,
                    version=cards.version+1, imported_at=excluded.imported_at
            ''', (video, title, data_json, int(time.time() * 1000)))
            return self._conn.execute('SELECT version FROM cards WHERE video=?', (video,)).fetchone()[0]

    def answers(self, video) -> dict:
        with self._lock:
            rows = self._conn.execute(
                'SELECT prompt, answer, answer_at, grade, grade_at FROM card_answers WHERE video=?',
                (video,)).fetchall()
            return {row['prompt']: {key: row[key] for key in ('answer', 'answer_at', 'grade', 'grade_at')}
                    for row in rows}

    def put_answer(self, video, prompt, answer, at_ms) -> bool:
        with self._lock, self._conn:
            cursor = self._conn.execute('''
                INSERT INTO card_answers(video, prompt, answer, answer_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(video, prompt) DO UPDATE SET answer=excluded.answer, answer_at=excluded.answer_at
                WHERE excluded.answer_at > card_answers.answer_at
            ''', (video, prompt, answer, at_ms))
            return cursor.rowcount == 1

    def put_grade(self, video, prompt, grade, at_ms):
        with self._lock, self._conn:
            self._conn.execute('''
                INSERT INTO card_answers(video, prompt, grade, grade_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(video, prompt) DO UPDATE SET grade=excluded.grade, grade_at=excluded.grade_at
            ''', (video, prompt, grade, at_ms))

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
