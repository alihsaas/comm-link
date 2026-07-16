FROM python:3.14-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*

# uv is fast and highly recommended
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

# We only need FastAPI, a server, and the Ollama SDK
RUN uv pip install --system --no-cache-dir fastapi hypercorn pydantic ollama

COPY main.py .

EXPOSE 8001
CMD ["hypercorn", "main:app", "--bind", "0.0.0.0:8001"]