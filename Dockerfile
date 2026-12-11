FROM node:22-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund --legacy-peer-deps
COPY web/ ./
RUN npm run build

FROM python:3.12-slim
# ffmpeg 只用來截影片畫面當縮圖
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
COPY server/requirements.txt /app/server/requirements.txt
RUN pip install --no-cache-dir -r /app/server/requirements.txt
COPY server/shelf /app/server/shelf
COPY --from=web /web/dist /app/web/dist
ENV PYTHONPATH=/app/server \
    SHELF_STATE=/state \
    SHELF_DIR=/shelf \
    COURSES_DIR=/courses \
    SHELF_DIST=/app/web/dist \
    TZ=Asia/Taipei \
    PYTHONUNBUFFERED=1
CMD ["uvicorn", "shelf.app:app", "--host", "127.0.0.1", "--port", "8850", "--proxy-headers"]
