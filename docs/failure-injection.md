# Failure Injection Guide

## Scenario 1 - Audio Worker Down

Goal: prove timeout/fallback/retry behavior across a real network boundary.

1. Start the stack:

```powershell
docker compose up --build
```

2. Record an audio note in the UI.
3. Stop the audio worker before pressing Transcribe:

```powershell
docker compose stop audio-worker
```

4. Press Transcribe.
5. Expected result:

- Java logs an ML worker failure with the `msgId` trace id.
- Clients receive fallback transcription text.
- SQLite message is marked `FAILED`, not permanently cached as completed.
- Admin metrics increment `failedWork`.

6. Recover and retry:

```powershell
docker compose start audio-worker
```

Press Transcribe again. Expected result: the same `msgId` can be retried and completed.

## Scenario 2 - Bounded Inference Queue Full

Goal: prove overload is intentional and measurable.

1. Set tight worker admission in `docker-compose.yml` or via environment:

```yaml
INFERENCE_WORKERS=1
INFERENCE_QUEUE_CAPACITY=1
INFERENCE_QUEUE_WAIT_MS=50
```

2. Restart:

```powershell
docker compose up --build
```

3. Trigger several transcription requests quickly.
4. Expected result:

- `audio-worker` returns HTTP 503 when its bounded admission slots are full.
- `/health` shows `rejected_requests` increasing.
- Java records fallback text, clears `inFlight`, and allows retry.

## Evidence To Capture

Save terminal output or screenshots showing:

- One successful `TRANSCRIPTION_READY` path.
- One failed/recovered `TRANSCRIPTION_READY` path.
- `X-Trace-ID` / `msgId` appearing in Java and audio-worker logs.
- Audio-worker `/health` before and after overload.
## Captured Scenario 1 - Audio Worker Down And Recovery

Date: 2026-07-16

Test message id: `MSG-client-72084809-F364`

### Commands Used

```powershell
node scripts/ws-failure-capture.mjs upload
docker compose stop audio-worker
node scripts/ws-failure-capture.mjs transcribe MSG-client-72084809-F364
docker compose start audio-worker
node scripts/ws-failure-capture.mjs transcribe MSG-client-72084809-F364
```

### Client-Side Failure Output

```text
EVENT {"event":"AUDIO_DECODED","msgId":"MSG-client-72084809-F364","from":"client-e77c497e","dsp_rms":8485.299382461411}
EVENT {"event":"TRANSCRIPTION_READY","msgId":"MSG-client-72084809-F364","from":"client-e77c497e","transcription":"[Transcription Unavailable]","expiresAt":0}
RESULT={"event":"TRANSCRIPTION_READY","msgId":"MSG-client-72084809-F364","from":"client-e77c497e","transcription":"[Transcription Unavailable]","expiresAt":0}
```

### Java Gateway Failure Logs

```text
java-websocket-server | [pool-2-thread-4] INFO comm.link.App - [System Event] Cache MISS (first run) for MSG-client-72084809-F364 requested by client-e77c497e
java-websocket-server | [ForkJoinPool.commonPool-worker-3] ERROR comm.link.App - [MSG-client-72084809-F364] ML worker call failed: java.util.concurrent.CompletionException: java.net.ConnectException
java-websocket-server | [ForkJoinPool.commonPool-worker-3] INFO comm.link.App - [System Event] Transcription failed/unavailable for MSG-client-72084809-F364 - will retry on next request
```

### Client-Side Recovery Output

```text
EVENT {"event":"AUDIO_DECODED","msgId":"MSG-client-72084809-F364","from":"client-5c1fbea4","dsp_rms":8485.299382461411}
EVENT {"event":"TRANSCRIPTION_READY","msgId":"MSG-client-72084809-F364","from":"client-5c1fbea4","transcription":"","expiresAt":1784215849424}
RESULT={"event":"TRANSCRIPTION_READY","msgId":"MSG-client-72084809-F364","from":"client-5c1fbea4","transcription":"","expiresAt":1784215849424}
```

### Java Gateway Recovery Logs

```text
java-websocket-server | [pool-2-thread-3] INFO comm.link.App - [System Event] Cache MISS (first run) for MSG-client-72084809-F364 requested by client-5c1fbea4
java-websocket-server | [ForkJoinPool.commonPool-worker-3] INFO comm.link.App - [System Event] Transcription READY for MSG-client-72084809-F364 (Inference: 3184.54ms, Total: 3187.29ms). Cached for 30s.
```

### Audio Worker Recovery Logs

```text
audio-worker | INFO: 2026-07-16 15:30:16,210 - [ML-WORKER] - Processing audio with duration 00:01.000
audio-worker | INFO: 2026-07-16 15:30:19,391 - [ML-WORKER] - [MSG-client-72084809-F364] Frame Transcribed | Bytes: 32000 | Duration: 1000.0ms | Ingest: 0.214ms | Queued: 0 | QueueWait: 0.133ms | Inference: 3184.537ms | Lang: en (0.4395)
```

### Result

The Java gateway survived the downstream service outage. It decoded the audio, attempted the HTTP worker call, logged the network failure with the trace id, returned fallback text, marked the transcription retryable, and successfully completed the same `msgId` after `audio-worker` restarted.
## Captured Scenario 2 - Bounded Inference Queue Full

Date: 2026-07-16

Temporary overload settings used for this capture:

```yaml
INFERENCE_WORKERS=1
INFERENCE_QUEUE_CAPACITY=1
INFERENCE_QUEUE_WAIT_MS=50
```

After capture, `docker-compose.yml` was restored to the normal settings:

```yaml
INFERENCE_QUEUE_CAPACITY=16
INFERENCE_QUEUE_WAIT_MS=250
```

### Command Used

```powershell
node scripts/ws-overload-capture.mjs 6
```

### Client-Side Overload Output

```text
Uploading 6 audio notes...
UPLOADED MSG-client-aca0a1eb-F365
UPLOADED MSG-client-be7a1a4d-F366
UPLOADED MSG-client-6913e8b8-F367
UPLOADED MSG-client-6bcf6c73-F368
UPLOADED MSG-client-26d9f8f8-F369
UPLOADED MSG-client-cb4898ae-F370
Transcribing 6 notes concurrently...
RESULT MSG-client-aca0a1eb-F365 event=TRANSCRIPTION_READY expiresAt=1784216606120 text=""
RESULT MSG-client-be7a1a4d-F366 event=TRANSCRIPTION_READY expiresAt=0 text="[Error: worker returned 503]"
RESULT MSG-client-6913e8b8-F367 event=TRANSCRIPTION_READY expiresAt=0 text="[Error: worker returned 503]"
RESULT MSG-client-6bcf6c73-F368 event=TRANSCRIPTION_READY expiresAt=0 text="[Error: worker returned 503]"
RESULT MSG-client-26d9f8f8-F369 event=TRANSCRIPTION_READY expiresAt=0 text="[Error: worker returned 503]"
RESULT MSG-client-cb4898ae-F370 event=TRANSCRIPTION_READY expiresAt=1784216606237 text=""
SUMMARY total=6 completed=2 fallback_or_rejected=4
```

### Audio Worker Health After Overload

```json
{"status":"ok","inference_workers":1,"inference_queue_capacity":1,"queued_or_running":0,"available_slots":2,"rejected_requests":4}
```

### Audio Worker Queue-Full Logs

```text
audio-worker | WARNING: 2026-07-16 15:42:53,310 - [ML-WORKER] - [MSG-client-6913e8b8-F367] Inference queue full (workers=1, queue_capacity=1, rejected=1).
audio-worker | WARNING: 2026-07-16 15:42:53,318 - [ML-WORKER] - [MSG-client-26d9f8f8-F369] Inference queue full (workers=1, queue_capacity=1, rejected=2).
audio-worker | WARNING: 2026-07-16 15:42:53,442 - [ML-WORKER] - [MSG-client-6bcf6c73-F368] Inference queue full (workers=1, queue_capacity=1, rejected=3).
audio-worker | WARNING: 2026-07-16 15:42:53,486 - [ML-WORKER] - [MSG-client-be7a1a4d-F366] Inference queue full (workers=1, queue_capacity=1, rejected=4).
```

### Java Gateway Logs

```text
java-websocket-server | [ForkJoinPool.commonPool-worker-4] INFO comm.link.App - [System Event] Transcription failed/unavailable for MSG-client-6913e8b8-F367 - will retry on next request
java-websocket-server | [ForkJoinPool.commonPool-worker-5] INFO comm.link.App - [System Event] Transcription failed/unavailable for MSG-client-26d9f8f8-F369 - will retry on next request
java-websocket-server | [ForkJoinPool.commonPool-worker-5] INFO comm.link.App - [System Event] Transcription failed/unavailable for MSG-client-6bcf6c73-F368 - will retry on next request
java-websocket-server | [ForkJoinPool.commonPool-worker-4] INFO comm.link.App - [System Event] Transcription failed/unavailable for MSG-client-be7a1a4d-F366 - will retry on next request
java-websocket-server | [ForkJoinPool.commonPool-worker-4] INFO comm.link.App - [System Event] Transcription READY for MSG-client-aca0a1eb-F365 (Inference: 2899.46ms, Total: 2902.48ms). Cached for 30s.
java-websocket-server | [ForkJoinPool.commonPool-worker-4] INFO comm.link.App - [System Event] Transcription READY for MSG-client-cb4898ae-F370 (Inference: 3009.63ms, Total: 3015.99ms). Cached for 30s.
```

### Result

The bounded inference queue behaved intentionally under overload. With one running inference slot and one queued slot, 2 of 6 concurrent requests completed and 4 were rejected with HTTP 503. The worker exposed `rejected_requests=4`, and the Java gateway converted those failures into retryable transcription failures instead of allowing unbounded backlog.