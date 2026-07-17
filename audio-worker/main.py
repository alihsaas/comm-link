from __future__ import annotations

import logging
import time
import os
import asyncio
from contextlib import asynccontextmanager
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

import numpy as np
from fastapi import FastAPI, UploadFile, File, HTTPException, Depends, Request

from faster_whisper import WhisperModel

logging.basicConfig(
    level=logging.INFO,
    format="%(levelname)s:\t  %(asctime)s - [ML-WORKER] - %(message)s",
)
logger = logging.getLogger("comm-link-worker")

AUDIO_SAMPLE_RATE = int(os.getenv("AUDIO_SAMPLE_RATE", "16000"))
WHISPER_MODEL_SIZE = os.getenv("WHISPER_MODEL_SIZE", "small")
WHISPER_DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
WHISPER_COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8")
MIN_AUDIO_MS_FOR_INFERENCE = int(os.getenv("MIN_AUDIO_MS_FOR_INFERENCE", "200"))


VAD_MIN_SPEECH_DURATION_MS = int(os.getenv("VAD_MIN_SPEECH_DURATION_MS", "250"))

EXPECTED_AUDIO_CODEC = "PCM16/16000/1/LE"

INFERENCE_WORKERS = int(os.getenv("INFERENCE_WORKERS", "2"))
INFERENCE_QUEUE_CAPACITY = int(os.getenv("INFERENCE_QUEUE_CAPACITY", "16"))
INFERENCE_QUEUE_WAIT_MS = int(os.getenv("INFERENCE_QUEUE_WAIT_MS", "250"))

_inference_pool = ThreadPoolExecutor(max_workers=INFERENCE_WORKERS)
_inference_slots = asyncio.Semaphore(INFERENCE_WORKERS + INFERENCE_QUEUE_CAPACITY)
_queued_or_running = 0
_rejected_requests = 0
_queue_lock = asyncio.Lock()


@asynccontextmanager
async def lifespan(app: FastAPI):
    from faster_whisper import WhisperModel as _WhisperModel  # noqa: F811

    logger.info(
        f"Loading Whisper model '{WHISPER_MODEL_SIZE}' "
        f"(device={WHISPER_DEVICE}, compute_type={WHISPER_COMPUTE_TYPE})..."
    )
    load_start = time.perf_counter()
    model = _WhisperModel(
        WHISPER_MODEL_SIZE,
        device=WHISPER_DEVICE,
        compute_type=WHISPER_COMPUTE_TYPE,
    )
    app.state.model = model
    logger.info(f"Model loaded in {(time.perf_counter() - load_start):.2f}s")

    if VAD_MIN_SPEECH_DURATION_MS > MIN_AUDIO_MS_FOR_INFERENCE:
        logger.warning(
            f"MIN_AUDIO_MS_FOR_INFERENCE ({MIN_AUDIO_MS_FOR_INFERENCE}ms) is below "
            f"VAD_MIN_SPEECH_DURATION_MS ({VAD_MIN_SPEECH_DURATION_MS}ms) - clips between "
            f"these thresholds will pass our own gate but may still be entirely filtered "
            f"out by VAD, returning empty text after a full inference pass."
        )

    yield
    logger.info("Shutting down inference pool...")
    app.state.model = None
    _inference_pool.shutdown(wait=True)


app = FastAPI(
    title="Comm-Link ML & Signal Processor",
    description="High-Throughput Audio Processing Engine over HTTP/2 via Hypercorn",
    version="1.0.0",
    lifespan=lifespan,
)


# Dependencies
async def get_model(request: Request) -> WhisperModel:
    model: Optional["WhisperModel"] = getattr(request.app.state, "model", None)
    if model is None:
        raise HTTPException(
            status_code=503,
            detail="ML model not available (still loading or shutting down)",
        )
    return model


async def require_audio_codec(request: Request) -> None:
    declared = request.headers.get("x-audio-codec")
    if declared is None:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Missing required header 'X-Audio-Codec'. "
                f"The Java gateway must send '{EXPECTED_AUDIO_CODEC}'."
            ),
        )
    if declared != EXPECTED_AUDIO_CODEC:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Codec mismatch: gateway sent '{declared}', "
                f"worker expects '{EXPECTED_AUDIO_CODEC}'. "
                f"Did the encoder change without updating the decoder?"
            ),
        )


def _pcm16le_bytes_to_float32(raw_bytes: bytes) -> tuple[np.ndarray, bool]:
    """Returns (audio, was_truncated). was_truncated is True if an odd trailing byte
    had to be dropped because it can't form a complete 16-bit sample."""
    usable_len = len(raw_bytes) - (len(raw_bytes) % 2)
    was_truncated = usable_len != len(raw_bytes)
    samples = np.frombuffer(raw_bytes[:usable_len], dtype="<i2")
    return samples.astype(np.float32) / 32768.0, was_truncated


def _run_transcription(
    model: "WhisperModel",
    audio: np.ndarray,
) -> tuple[str, dict]:
    segments, info = model.transcribe(
        audio,
        language=None,
        beam_size=5,
        vad_filter=True,
        vad_parameters={"min_speech_duration_ms": VAD_MIN_SPEECH_DURATION_MS},
    )
    text = "".join(segment.text for segment in segments).strip()
    meta = {
        "detected_language": info.language,
        "language_probability": round(info.language_probability, 4),
        "duration_s": round(info.duration, 3),
    }
    return text, meta


async def _track_queue_depth(delta: int) -> int:
    global _queued_or_running
    async with _queue_lock:
        _queued_or_running += delta
        return _queued_or_running


async def _mark_rejected() -> int:
    global _rejected_requests
    async with _queue_lock:
        _rejected_requests += 1
        return _rejected_requests


@app.get("/health")
async def health(request: Request):
    model = getattr(request.app.state, "model", None)
    queued = await _track_queue_depth(0)  # Read current value with lock
    return {
        "status": "ok" if model is not None else "loading",
        "inference_workers": INFERENCE_WORKERS,
        "inference_queue_capacity": INFERENCE_QUEUE_CAPACITY,
        "queued_or_running": queued,
        "available_slots": _inference_slots._value,
        "rejected_requests": _rejected_requests,
    }


@app.post("/process-audio")
async def process_audio(
    request: Request,
    audio_file: UploadFile = File(...),
    model: WhisperModel = Depends(get_model),
    _: None = Depends(require_audio_codec),
):
    start_time = time.perf_counter()
    trace_id = request.headers.get("x-trace-id", "untraced")

    try:
        raw_bytes = await audio_file.read()
        packet_size = len(raw_bytes)

        if packet_size == 0:
            logger.warning(f"[{trace_id}] Intercepted an empty binary frame.")
            raise HTTPException(status_code=400, detail="Audio payload contains 0 bytes.")

        ingest_latency_ms = (time.perf_counter() - start_time) * 1000

        audio, was_truncated = _pcm16le_bytes_to_float32(raw_bytes)
        if was_truncated:
            logger.warning(
                f"[{trace_id}] Odd-length PCM payload ({packet_size} bytes); "
                f"trailing byte was dropped."
            )

        audio_duration_ms = (len(audio) / AUDIO_SAMPLE_RATE) * 1000

        if audio_duration_ms < MIN_AUDIO_MS_FOR_INFERENCE:
            logger.info(
                f"[{trace_id}] Frame below {MIN_AUDIO_MS_FOR_INFERENCE}ms threshold "
                f"({audio_duration_ms:.1f}ms); skipping inference."
            )
            total_latency_ms = (time.perf_counter() - start_time) * 1000
            return {
                "status": "success",
                "transcription": "",
                "telemetry": {
                    "trace_id": trace_id,
                    "bytes_ingested": packet_size,
                    "audio_duration_ms": round(audio_duration_ms, 2),
                    "worker_latency_ms": round(total_latency_ms, 2),
                    "truncated_odd_byte": was_truncated,
                },
                "pipeline_payload": {
                    "codec_layer": EXPECTED_AUDIO_CODEC,
                    "inference_executed": False,
                    "skip_reason": "below_min_duration",
                },
            }

        queue_wait_start = time.perf_counter()
        try:
            await asyncio.wait_for(
                _inference_slots.acquire(),
                timeout=INFERENCE_QUEUE_WAIT_MS / 1000,
            )
        except asyncio.TimeoutError:
            rejected = await _mark_rejected()
            logger.warning(
                f"[{trace_id}] Inference queue full "
                f"(workers={INFERENCE_WORKERS}, queue_capacity={INFERENCE_QUEUE_CAPACITY}, "
                f"rejected={rejected})."
            )
            raise HTTPException(status_code=503, detail="Inference queue full; retry later.")

        queue_wait_ms = (time.perf_counter() - queue_wait_start) * 1000
        depth_at_submit = await _track_queue_depth(1)
        if depth_at_submit > INFERENCE_WORKERS:
            logger.info(
                f"[{trace_id}] Queued behind {depth_at_submit - 1} other request(s) "
                f"({INFERENCE_WORKERS} inference worker(s) available)."
            )

        loop = asyncio.get_running_loop()
        transcription_start = time.perf_counter()
        try:
            text, whisper_meta = await loop.run_in_executor(
                _inference_pool,
                _run_transcription,
                model,
                audio,
            )
        finally:
            _inference_slots.release()
            await _track_queue_depth(-1)

        inference_latency_ms = (time.perf_counter() - transcription_start) * 1000
        total_latency_ms = (time.perf_counter() - start_time) * 1000

        if not text and audio_duration_ms >= MIN_AUDIO_MS_FOR_INFERENCE:
            logger.info(
                f"[{trace_id}] Inference produced empty text for a "
                f"{audio_duration_ms:.1f}ms clip - likely fully filtered by VAD "
                f"(min_speech_duration_ms={VAD_MIN_SPEECH_DURATION_MS})."
            )

        logger.info(
            f"[{trace_id}] Frame Transcribed | Bytes: {packet_size} | "
            f"Duration: {audio_duration_ms:.1f}ms | "
            f"Ingest: {ingest_latency_ms:.3f}ms | "
            f"Queued: {depth_at_submit - 1} | "
            f"QueueWait: {queue_wait_ms:.3f}ms | "
            f"Inference: {inference_latency_ms:.3f}ms | "
            f"Lang: {whisper_meta['detected_language']} "
            f"({whisper_meta['language_probability']})"
        )

        return {
            "status": "success",
            "transcription": text,
            "telemetry": {
                "trace_id": trace_id,
                "bytes_ingested": packet_size,
                "audio_duration_ms": round(audio_duration_ms, 2),
                "worker_latency_ms": round(total_latency_ms, 2),
                "inference_latency_ms": round(inference_latency_ms, 2),
                "queue_wait_ms": round(queue_wait_ms, 2),
                "queued_ahead_of_this_request": max(0, depth_at_submit - 1),
                "truncated_odd_byte": was_truncated,
            },
            "pipeline_payload": {
                "codec_layer": EXPECTED_AUDIO_CODEC,
                "inference_executed": True,
                "detected_language": whisper_meta["detected_language"],
                "language_probability": whisper_meta["language_probability"],
            },
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[{trace_id}] Critical exception while processing audio: {e}")
        raise HTTPException(
            status_code=500, detail="Internal processing error during byte compilation."
        )