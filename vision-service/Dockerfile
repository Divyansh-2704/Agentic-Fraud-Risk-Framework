# Face and signature comparison service. Keeps no data: images are only ever in memory, for one request.
FROM python:3.12-slim AS models
WORKDIR /build
RUN pip install --no-cache-dir numpy==2.5.5 safetensors==0.8.0
COPY download_models.py .
RUN MODELS_DIR=/models python download_models.py

FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 MODELS_DIR=/app/models PORT=80
WORKDIR /app
COPY requirements.txt .
# Compile now: the file system is read-only at run time, and it makes the first request faster.
RUN pip install --no-cache-dir -r requirements.txt && python -m compileall -q /usr/local/lib/python3.12/site-packages || true
RUN python -c "import cv2, fastapi, pypdfium2, timm, torch, transformers"
COPY --from=models /models ./models
COPY main.py engines.py ./
RUN useradd --no-create-home --uid 10001 app
USER app
# 80 is where Vercel sends requests by default; docker-compose.yml sets 5056 for local use.
EXPOSE 80
CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port ${PORT} --no-access-log"]
