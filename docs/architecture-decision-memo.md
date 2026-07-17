# Architecture Decision Memo - Bounded Backpressure

## Decision

The project uses bounded admission queues instead of unbounded thread creation or unlimited request backlog. The Java gateway has separate bounded executors for decode, dispatch, and disk I/O. The audio worker uses a bounded semaphore in front of the Python `ThreadPoolExecutor`, sized as `INFERENCE_WORKERS + INFERENCE_QUEUE_CAPACITY`.

## Q1. What guarantee does this design provide?

The system guarantees that CPU-heavy decode and inference work cannot grow without limit. When the Java executor queues fill, callers experience backpressure. When the audio-worker inference window fills, the service waits briefly and then returns HTTP 503 so the Java gateway can use its fallback path.

## Q2. What failure modes does it prevent?

It prevents unbounded memory growth, unbounded queued inference requests, runaway thread creation, and GPU worker collapse under bursts. It also prevents a slow audio worker from silently accumulating minutes of hidden backlog.

## Q3. What failure modes does it introduce?

Requests can be delayed or rejected during overload. A 503 response means a client may need to retry later. Java blocking backpressure can slow producers when executor queues are full, so admin metrics must be watched during high load.

## Q4. How does it behave under overload? Give measured numbers.

Use this command to collect the measured numbers for the submitted machine:

```powershell
docker compose --profile load-test up --build bot-service
```

The bot-service reports throughput and p50/p95/p99 chat latency every few seconds. For inference overload, lower `INFERENCE_QUEUE_CAPACITY` to `1`, restart the stack, and submit multiple transcription requests. The audio-worker `/health` endpoint exposes `queued_or_running`, `available_slots`, and `rejected_requests`.

Record final values in `docs/load-test-evidence.md` after running on the presentation laptop.

## Q5. How would a new engineer debug it?

1. Open the admin dashboard and inspect active clients, queue depths, delayed executor work, failed work, and last worker latency.
2. Search logs by `msgId`; Java sends that value as `X-Trace-ID` to the audio worker.
3. Check `audio-worker /health` for queue saturation and rejected requests.
4. For retry bugs, inspect SQLite `messages.status`: `FAILED` is intentionally retryable, while `COMPLETED` is cached until expiry.
5. For load issues, compare bot-service p95/p99 latency with Java queue depths.