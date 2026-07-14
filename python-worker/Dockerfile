FROM python:3.14-slim

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

WORKDIR /app

RUN uv pip install --system --no-cache-dir fastapi hypercorn pydantic python-multipart numpy faster-whisper

COPY main.py .

# Default cache dir – overridden by Compose to a named volume so the model
# is not re-downloaded on every rebuild.
ENV HF_HOME=/cache/huggingface

EXPOSE 8000
CMD ["hypercorn", "main:app", "--bind", "0.0.0.0:8000"]