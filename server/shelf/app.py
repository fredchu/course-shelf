"""課架 API, media responses and the built single-page app."""
import asyncio
import base64
from contextlib import asynccontextmanager
import json
import os
from pathlib import Path
import subprocess
import threading
import time
from typing import Annotated

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, PlainTextResponse, Response
from pydantic import BaseModel, Field

from .agent import add_agent_routes
from .catalog import Catalog, load_settings, scan
from .cards import add_card_routes
from .notes import add_note_routes
from .store import Store


RESCAN_SECONDS = 600
NEW_DAYS = 14
# A fixed neutral JPEG for audio entries (no ffmpeg or source artwork needed).
AUDIO_POSTER = base64.b64decode(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////'
    '//////////////////////////////////////////////////////2wBDAf//////'
    '////////////////////////////////////////////////////////////////'
    '//////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAA'
    'AAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQR'
    'AQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKgA/9k='
)


class BglogIn(BaseModel):
    lines: list[Annotated[str, Field(max_length=2000)]] = Field(max_length=500)


BGLOG_KEEP = 5000


class FavoriteIn(BaseModel):
    on: bool


class ProgressIn(BaseModel):
    position: float = Field(ge=0, allow_inf_nan=False)
    length: float = Field(ge=0, allow_inf_nan=False)
    watched_at: float = Field(ge=0, allow_inf_nan=False)


def create_app() -> FastAPI:
    state = Path(os.environ.get('SHELF_STATE', './state'))
    shelf_dir = Path(os.environ.get('SHELF_DIR', '/shelf'))
    courses_dir = Path(os.environ.get('COURSES_DIR', '/courses'))
    dist = Path(os.environ.get('SHELF_DIST', str(Path(__file__).resolve().parents[2] / 'web' / 'dist'))).resolve()
    settings = load_settings(os.environ.get('SHELF_CONFIG'))
    groups = {g['id']: (rank, g.get('unit', {})) for rank, g in enumerate(settings['groups'])}
    scan_lock = threading.Lock()
    poster_lock = threading.Lock()

    def rescan():
        with scan_lock:
            fresh = scan(shelf_dir, courses_dir, settings)
            if fresh.ok:
                app.state.store.save_catalog(fresh)
                app.state.store.record_shelved(fresh, time.time())
                app.state.catalog = fresh
            else:
                old = app.state.catalog
                app.state.catalog = Catalog(old.videos, old.courses, False, fresh.problem)
            return {'ok': app.state.catalog.ok, 'problem': app.state.catalog.problem}

    async def background_rescan(stop):
        while not stop.is_set():
            try:
                await asyncio.wait_for(stop.wait(), timeout=RESCAN_SECONDS)
            except TimeoutError:
                await asyncio.to_thread(rescan)

    @asynccontextmanager
    async def lifespan(app):
        app.state.store = Store(state)
        app.state.catalog = app.state.store.load_catalog()
        try:
            for note_id in app.state.store.purge_deleted(int(time.time() * 1000) - 30 * 86400 * 1000):
                (state / 'shots' / f'{note_id}.jpg').unlink(missing_ok=True)
            await asyncio.to_thread(rescan)
            stop = asyncio.Event()
            task = asyncio.create_task(background_rescan(stop))
            try:
                yield
            finally:
                # Let an in-flight threaded scan finish before closing SQLite.
                stop.set()
                await task
        finally:
            app.state.store.close()

    app = FastAPI(lifespan=lifespan)
    app.state.poster_lock = poster_lock

    def require_video(catalog, vid):
        video = catalog.videos.get(vid)
        if video is None:
            raise HTTPException(404, 'Video not found')
        return video

    def require_course(catalog, cid):
        course = next((c for c in catalog.courses if c.id == cid), None)
        if course is None:
            raise HTTPException(404, 'Course not found')
        return course

    def video_out(catalog, video, progress):
        p = progress.get(video.id, {})
        position, length = p.get('position', 0), p.get('length', 0)
        return dict(
            id=video.id, kind=video.kind, title=video.title, course=video.course,
            course_title=require_course(catalog, video.course).title,
            chapter=video.chapter, date=video.date, has_sub=video.sub is not None,
            has_small=video.small is not None, has_handout=video.handout is not None,
            has_sound=video.sound is not None,
            position=position, length=length, watched_at=p.get('watched_at', 0),
            done=length > 0 and position >= length * 0.97,
            stamps=p.get('stamps', [])[-6:],
            fav=p.get('fav', 0) > 0, shelved_at=p.get('shelved_at', 0),
            duration_hint=video.duration_hint,
        )

    def download_bytes(video):
        """iPhone App 離線下載會用掉的容量：有小檔就下載小檔，再加字幕。只在課程頁與播放頁算（首頁影片多，不逐一讀檔案大小）"""
        total = 0
        for path in (video.small or video.file, video.sub):
            try:
                total += path.stat().st_size if path else 0
            except OSError:
                pass
        return total

    def course_out(catalog, course, progress):
        videos = [video_out(catalog, catalog.videos[vid], progress)
                  for _, ids in course.chapters for vid in ids]
        rank, unit = groups.get(course.group, (len(groups), {}))
        return dict(id=course.id, title=course.title, group=course.group, rank=rank, unit=unit,
                    label=settings['labels'].get(course.id), total=len(videos), done=sum(v['done'] for v in videos),
                    last_watched_at=max((v['watched_at'] for v in videos), default=0))

    def load_progress():
        progress = app.state.store.progress()
        for vid, days in app.state.store.stamps().items():
            progress.setdefault(vid, {})['stamps'] = days
        for vid, at in app.state.store.favorites().items():
            progress.setdefault(vid, {})['fav'] = at
        for vid, at in app.state.store.shelved().items():
            progress.setdefault(vid, {})['shelved_at'] = at
        return progress

    @app.get('/api/home')
    def home():
        catalog, progress = app.state.catalog, load_progress()
        continuing = [video_out(catalog, v, progress) for v in catalog.videos.values()]
        continuing = [v for v in continuing if v['position'] > 15 and not v['done']]
        continuing.sort(key=lambda v: v['watched_at'], reverse=True)
        everything = [video_out(catalog, v, progress) for v in catalog.videos.values()]
        # 新上架：最近 14 天放上來、還沒開始看的，新的在前
        since = time.time() - NEW_DAYS * 86400
        # 同一天上架的照課程裡的順序排（一次下載一整章時，才不會從最後一堂倒著列）
        day = lambda v: time.strftime('%Y-%m-%d', time.localtime(v['shelved_at']))
        fresh = [v for v in everything if v['shelved_at'] > since and v['watched_at'] == 0]
        latest = {}
        for v in fresh:
            key = (day(v), v['course'])
            latest[key] = max(latest.get(key, 0), v['shelved_at'])
        # 同一天裡，最晚有新片的那門課排前面；同一門課照上課順序
        fresh.sort(key=lambda v: catalog.videos[v['id']].sort)
        fresh.sort(key=lambda v: (day(v), latest[(day(v), v['course'])]), reverse=True)
        favs = {vid: p['fav'] for vid, p in progress.items() if p.get('fav')}
        favorites = sorted((v for v in everything if v['id'] in favs),
                           key=lambda v: favs[v['id']], reverse=True)
        return dict(ok=catalog.ok, problem=catalog.problem,
                    resume=continuing[0] if continuing else None, continuing=continuing,
                    fresh=fresh, favorites=favorites,
                    courses=[course_out(catalog, c, progress) for c in catalog.courses])

    @app.get('/api/courses/{cid}')
    def course_detail(cid: str):
        catalog, progress = app.state.catalog, load_progress()
        course = require_course(catalog, cid)
        return dict(course=course_out(catalog, course, progress), chapters=[
            dict(title=title, videos=[dict(video_out(catalog, catalog.videos[vid], progress),
                                           download_bytes=download_bytes(catalog.videos[vid])) for vid in ids])
            for title, ids in course.chapters
        ])

    @app.get('/api/videos/{vid}')
    def video_detail(vid: str):
        catalog, progress = app.state.catalog, load_progress()
        video = require_video(catalog, vid)
        course = require_course(catalog, video.course)
        ids = [vid for _, chapter_ids in course.chapters for vid in chapter_ids]
        index = ids.index(vid)
        prev = ids[index - 1] if index else None
        following = ids[index + 1] if index + 1 < len(ids) else None
        # 上一堂／下一堂的標題、長度、日期章一起附上，播放頁不必再抓整門課
        neighbor = lambda nid: video_out(catalog, catalog.videos[nid], progress) if nid else None
        return dict(video_out(catalog, video, progress), prev=prev, next=following,
                    prev_video=neighbor(prev), next_video=neighbor(following), parts=read_parts(video),
                    has_card=app.state.store.has_card(vid), download_bytes=download_bytes(video))

    def read_parts(video):
        """影片裡的段落（點時間跳轉用）：課架影片在資料夾的 parts.json，sat 課在 段落/<堂號>.json。
        每次現讀：事後補上也不必重新掃描。"""
        try:
            items = json.loads(video.parts.read_text(encoding='utf-8')) if video.parts else []
        except (OSError, ValueError):
            return []
        if not isinstance(items, list):
            return []
        parts = [dict(start=item['start'], title=item['title']) for item in items
                 if isinstance(item, dict) and isinstance(item.get('start'), int) and item['start'] >= 0
                 and isinstance(item.get('title'), str) and item['title'].strip()]
        return sorted(parts, key=lambda part: part['start'])

    @app.post('/api/progress/{vid}')
    def save_progress(vid: str, body: ProgressIn):
        require_video(app.state.catalog, vid)
        return {'applied': app.state.store.set_progress(vid, body.position, body.length, body.watched_at)}

    @app.post('/api/favorites/{vid}')
    def favorite(vid: str, body: FavoriteIn):
        require_video(app.state.catalog, vid)
        app.state.store.set_favorite(vid, body.on, time.time())
        return {'fav': body.on}

    # 播放紀錄：手機在播放頁打開「背景播放紀錄」時把事件送回來，不必接線也能查 iPhone 上發生的事
    bglog_path = state / 'bglog.txt'
    bglog_lock = threading.Lock()

    @app.post('/api/bglog')
    def bglog_append(body: BglogIn):
        new = [' '.join(line.splitlines()) for line in body.lines]
        with bglog_lock:
            old = bglog_path.read_text().splitlines() if bglog_path.exists() else []
            kept = (old + new)[-BGLOG_KEEP:]
            bglog_path.write_text(''.join(line + '\n' for line in kept))
        return {'saved': len(new)}

    @app.get('/api/bglog', response_class=PlainTextResponse)
    def bglog_tail(tail: int = 200):
        lines = bglog_path.read_text().splitlines() if bglog_path.exists() else []
        return ''.join(line + '\n' for line in lines[-max(1, tail):])

    @app.post('/api/rescan')
    def scan_now():
        return rescan()

    @app.api_route('/api/media/{vid}/{asset}', methods=['GET', 'HEAD'])
    def media(vid: str, asset: str):
        video = require_video(app.state.catalog, vid)
        if asset == 'poster.jpg':
            if video.kind == 'audio':
                return Response(AUDIO_POSTER, media_type='image/jpeg')
            poster = state / 'posters' / f'{vid}.jpg'
            poster_headers = {'Cache-Control': 'public, max-age=604800'}
            if poster.is_file():
                return FileResponse(poster, media_type='image/jpeg', headers=poster_headers)
            with poster_lock:
                if not poster.is_file():
                    if not video.file.is_file():
                        raise HTTPException(404, 'Media file not found')
                    poster.parent.mkdir(parents=True, exist_ok=True)
                    temporary = poster.with_suffix('.tmp.jpg')
                    try:
                        subprocess.run([
                            'ffmpeg', '-y', '-ss', '60', '-i', str(video.file),
                            '-frames:v', '1', '-vf', 'scale=640:-1', str(temporary),
                        ], check=True, capture_output=True, timeout=60)
                        if not temporary.is_file() or not temporary.stat().st_size:
                            raise OSError('No poster generated')
                        temporary.replace(poster)
                    except (OSError, subprocess.SubprocessError) as exc:
                        raise HTTPException(503, 'Poster temporarily unavailable') from exc
                    finally:
                        temporary.unlink(missing_ok=True)
            return FileResponse(poster, media_type='image/jpeg', headers=poster_headers)
        choices = {
            'video': (video.file, 'audio/mp4' if video.kind == 'audio' else 'video/mp4'),
            'small': (video.small, 'video/mp4'),
            'sound': (video.sound, 'audio/mp4'),
            'sub.vtt': (video.sub, 'text/vtt'),
            'handout.pdf': (video.handout, 'application/pdf'),
        }
        path, mime = choices.get(asset, (None, None))
        if path is None or not path.is_file():
            raise HTTPException(404, 'Media file not found')
        headers = {'Cache-Control': 'public, max-age=3600'} if asset == 'sub.vtt' else None
        return FileResponse(path, media_type=mime, headers=headers)

    add_card_routes(app, require_video=require_video)
    add_note_routes(app, require_video=require_video, read_parts=read_parts, state=state)
    add_agent_routes(app, video_out=video_out, require_video=require_video, require_course=require_course,
                     load_progress=load_progress, read_parts=read_parts)

    @app.get('/{path:path}')
    def spa(path: str, request: Request):
        if path == 'api' or path.startswith('api/'):
            raise HTTPException(404, 'API not found')
        target = (dist / path).resolve()
        if path and target.is_relative_to(dist) and target.is_file():
            if path.startswith('assets/'):
                cache = 'public, max-age=31536000, immutable'
            elif target.suffix in ('.png', '.ico', '.svg', '.webmanifest'):
                cache = 'public, max-age=86400'
            else:
                cache = 'no-cache'
            headers = {'Cache-Control': cache}
            # build 時已先壓好 .br／.gz（JS、CSS），瀏覽器收哪種就回哪種
            if path.startswith('assets/') and target.suffix in ('.js', '.css'):
                headers['Vary'] = 'Accept-Encoding'
                accepted = request.headers.get('accept-encoding', '')
                for encoding, suffix in (('br', '.br'), ('gzip', '.gz')):
                    packed = target.with_name(target.name + suffix)
                    if encoding in accepted and packed.is_file():
                        media_type = 'text/javascript' if target.suffix == '.js' else 'text/css'
                        return FileResponse(packed, media_type=media_type,
                                            headers={**headers, 'Content-Encoding': encoding})
            return FileResponse(target, headers=headers)
        # 程式檔、樣式檔找不到就是找不到，不能回首頁：離線程式會把那份首頁當成程式檔永久存起來
        if path.startswith('assets/'):
            raise HTTPException(404, 'File not found')
        index = dist / 'index.html'
        if not index.is_file():
            return PlainTextResponse('Web UI has not been built', status_code=503)
        return FileResponse(index, headers={'Cache-Control': 'no-cache'})

    return app


app = create_app()
