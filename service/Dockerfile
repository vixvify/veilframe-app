FROM python:3.13-slim-bookworm
WORKDIR /srv/veilframe

ARG INSTALL_INFERENCE=1
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 YOLO_CONFIG_DIR=/tmp/ultralytics YOLO_AUTOINSTALL=false

RUN if [ "$INSTALL_INFERENCE" = "1" ]; then \
      apt-get update && \
      apt-get install -y --no-install-recommends libgl1 libglib2.0-0 && \
      rm -rf /var/lib/apt/lists/* && \
      python -m pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch torchvision; \
    fi

COPY pyproject.toml ./
COPY app/ ./app/
RUN if [ "$INSTALL_INFERENCE" = "1" ]; then \
      python -m pip install --no-cache-dir '.[inference]'; \
    else \
      python -m pip install --no-cache-dir .; \
    fi

USER 10001
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
