FROM python:3.11-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    OMP_NUM_THREADS=2 \
    MKL_NUM_THREADS=2 \
    YOLO_CONFIG_DIR=/tmp/ultralytics \
    CARD_GEOMETRY_CACHE_DIR=/models \
    HF_HUB_DISABLE_TELEMETRY=1

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*
COPY services/card-geometry/requirements.txt ./requirements.txt
# CPU wheels avoid shipping CUDA into a CPU-only internal inference service.
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch==2.6.0 torchvision==0.21.0 \
    && pip install -r requirements.txt \
    && groupadd --gid 10001 geometry \
    && useradd --uid 10001 --gid geometry --no-create-home geometry \
    && mkdir -p /models \
    && chown geometry:geometry /models
COPY --chown=geometry:geometry services/card-geometry/app.py services/card-geometry/models.json ./
COPY --chown=geometry:geometry services/card-geometry/NOTICE services/card-geometry/LICENSE.cardstream ./
COPY --chown=geometry:geometry services/card-geometry/card_geometry ./card_geometry
USER geometry
EXPOSE 8080
# The health request starts warmup without any user image. Do not publish this
# port outside the private Compose network; Express authenticates clients.
HEALTHCHECK --interval=15s --timeout=5s --start-period=300s --retries=3 \
    CMD python -c "import os,urllib.request; t=os.environ.get('CARD_GEOMETRY_SERVICE_TOKEN',''); h={'Authorization':'Bearer '+t} if t else {}; urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8080/healthz',headers=h),timeout=3)"
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8080", "--workers", "1", "--limit-concurrency", "16", "--timeout-keep-alive", "5", "--no-access-log"]
