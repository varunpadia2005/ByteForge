FROM node:24-bookworm-slim AS node
FROM python:3.12-slim-bookworm
COPY --from=node /usr/local/bin/node /usr/local/bin/node
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libatomic1 ca-certificates \
    && rm -rf /var/lib/apt/lists/* && node --version && ffmpeg -version
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt 'yt-dlp[default]'
COPY api/video.py api/video.py
USER 10001:10001
EXPOSE 8080
CMD ["python","-u","api/video.py"]
