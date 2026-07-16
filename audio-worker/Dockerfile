FROM python:3.14-slim

# 1. Install curl for healthchecks
# 2. Install build-essential and compilers so uv can build ML libraries from source
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
    curl \
    build-essential \
    python3-dev \
    gcc \
    g++ \
    && rm -rf /var/lib/apt/lists/*

# Copy uv package manager
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

WORKDIR /app

# Install dependencies. 
# Expect this step to take longer as it compiles numpy/faster-whisper from source.
RUN uv pip install --system --no-cache-dir \
    fastapi \
    hypercorn \
    pydantic \
    python-multipart \
    numpy \
    faster-whisper \
    nvidia-cublas-cu12 \
    nvidia-cudnn-cu12

# Explicitly link the NVIDIA CUDA libraries for CTranslate2
# Note: Path updated to reflect python3.14
ENV LD_LIBRARY_PATH="/usr/local/lib/python3.14/site-packages/nvidia/cublas/lib:/usr/local/lib/python3.14/site-packages/nvidia/cudnn/lib:$LD_LIBRARY_PATH"

# Set Hugging Face cache directory to the named volume
ENV HF_HOME=/cache/huggingface

COPY main.py .

EXPOSE 8000
CMD ["hypercorn", "main:app", "--bind", "0.0.0.0:8000"]