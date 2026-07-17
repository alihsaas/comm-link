# Audio Comm-Link - Topic A Final Project

Selected topic: **Topic A - Real-Time Web or Internet Backend**

Audio Comm-Link is a real-time WebSocket communication backend with browser clients, live chat, audio-note upload, on-demand transcription, and an LLM bot named Mir. The Java 21 WebSocket gateway is the main service. It fans out real-time events to connected clients and crosses real network boundaries to Python worker services for audio transcription and LLM responses.

## Architecture

Components:

- `java-server`: Java 21 WebSocket gateway on port `8887`.
- `frontend`: React/Vite browser UI served by nginx on port `5173` in Docker.
- `audio-worker`: FastAPI transcription service on port `8000`.
- `llm-worker`: FastAPI service that calls Ollama on port `8001`.
- `bot-service`: configurable WebSocket load-test clients, defaulting to 50 clients.

Network boundaries:

- Browser clients to Java gateway: WebSocket JSON and binary frames.
- Java gateway to audio worker: HTTP multipart request with `X-Trace-ID` and `X-Audio-Codec`.
- Java gateway to LLM worker: HTTP JSON request.
- LLM worker to Ollama: HTTP over the Docker network.

See [architecture](docs/architecture.md) for diagrams.

## Requirements Checklist

| Requirement | Status | Evidence |
| --- | --- | --- |
| Topic A clearly stated | Complete | This README |
| Java 21 main language | Complete | `java-server/app/build.gradle` toolchain |
| Gradle build | Complete | `java-server/gradlew.bat test` |
| Real concurrent entry point | Complete | Java WebSocket server on `8887` |
| At least 50 concurrent clients | Complete when load profile is run | `docker compose --profile load-test up bot-service`, default `BOT_COUNT=50` |
| Per-client/user ordering without one global lock | Complete for chat/event ordering by generated message ids and timestamped DB writes | `App.java` `sequenceTracker`, `chat_messages` timestamp ordering |
| Bounded queue or executor | Complete | Java bounded executors; audio worker bounded admission semaphore |
| Backpressure / overload policy | Complete | Java blocking backpressure; audio worker 503 when bounded inference queue is full |
| Shared mutable state protected | Complete | `ConcurrentHashMap`, `AtomicInteger`, synchronized SQLite access |
| Async pipeline / fan-out | Complete | WebSocket broadcast, decode executor, async HTTP workers |
| Timeout and fallback | Complete | ffmpeg decode timeout, Java HTTP `.orTimeout`, fallback text on worker failure |
| Metrics | Complete | Admin `STATS_UPDATE`, audio worker `/health`, bot-service percentile output |
| Graceful shutdown | Complete | Java shutdown hook and executor termination |
| Distributed final version | Complete | Docker services over internal network |
| Failure handling and tracing | Complete | `X-Trace-ID`, logs, retryable failed transcription state |
| Stress/load evidence | Ready to collect | [load test evidence](docs/load-test-evidence.md) |
| Failure injection evidence | Ready to collect | [failure injection](docs/failure-injection.md) |
| Diagrams | Complete | [architecture](docs/architecture.md) |
| Concurrency scorecard | Complete | [scorecard](docs/concurrency-scorecard.md) |
| Architecture decision memo | Complete | [memo](docs/architecture-decision-memo.md) |
| Presentation/demo script | Complete | [demo script](docs/demo-script.md) |

## Run Locally With Docker

```powershell
docker compose up --build
```

Open the UI at `http://localhost:5173`.

## Run Java Tests

```powershell
cd java-server
.\gradlew.bat test
```

The test suite includes a sequential vs parallel CPU benchmark. Gradle may hide standard output unless run with `--info`:

```powershell
cd java-server
.\gradlew.bat test --info --tests comm.link.CpuBenchmarkTest
```

## Run Frontend Build

```powershell
cd frontend
npm run build
```

## Run Bot-Service Unit Tests

```powershell
python -m unittest bot-service/test_bot_service.py
```

## Run 50-Client Load Test

Start the main stack, then run the load-test profile:

```powershell
docker compose up --build
```

In another terminal:

```powershell
docker compose --profile load-test up --build bot-service
```

The bot logs include active clients, sent messages, observed echoes, throughput, p50, p95, and p99 latency.

## Failure Injection

See [failure injection](docs/failure-injection.md). Required scenarios:

1. Stop `audio-worker` during a transcription request. The Java server returns fallback text and marks the item retryable.
2. Overload `audio-worker` by lowering `INFERENCE_QUEUE_CAPACITY` and running concurrent transcription requests. The worker returns HTTP 503 instead of accepting unbounded backlog.

## Submission Files

- Diagrams: `docs/architecture.md`.
- Load-test evidence: `docs/load-test-evidence.md`.
- Failure evidence: `docs/failure-injection.md`.
- Scorecard: `docs/concurrency-scorecard.md`.
- Memo: `docs/architecture-decision-memo.md`.