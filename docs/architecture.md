# Architecture Diagrams

## System Architecture

```mermaid
flowchart LR
    Client["Browser clients<br/>WebSocket JSON + binary audio"] -->|"ws://:8887"| Java["Java 21 WebSocket Gateway"]
    Admin["Admin dashboard"] -->|"WebSocket stats/logs"| Java
    Java -->|"HTTP multipart<br/>X-Trace-ID, X-Audio-Codec"| Audio["FastAPI audio-worker<br/>bounded inference admission"]
    Java -->|"HTTP JSON prompt"| LLM["FastAPI llm-worker"]
    LLM -->|"HTTP"| Ollama["Ollama model service"]
    Java --> SQLite["SQLite WAL state store"]
    Bot["50 load-test bots"] -->|"WebSocket"| Java
```

## Async Sequence Diagram

```mermaid
sequenceDiagram
    participant C as Client
    participant J as Java WebSocket Gateway
    participant D as Decode Executor
    participant A as Audio Worker
    participant DB as SQLite
    participant O as Other Clients

    C->>J: Binary audio frame
    J->>DB: Save audio metadata
    J-->>O: AUDIO_SAVED
    C->>J: TRANSCRIBE msgId
    J->>J: Deduplicate with inFlight map
    J->>D: Decode compressed audio to PCM
    D-->>J: PCM + RMS
    J-->>O: AUDIO_DECODED
    J->>A: HTTP multipart with X-Trace-ID
    A->>A: Bounded semaphore admission
    A-->>J: JSON transcription + telemetry
    J->>DB: Mark COMPLETED or FAILED
    J-->>O: TRANSCRIPTION_READY
    J-->>O: STATS_UPDATE to admins
```

## Failure Propagation Diagram

```mermaid
flowchart TD
    Request["TRANSCRIBE request"] --> Decode["ffmpeg decode with timeout"]
    Decode -->|"timeout/error"| DecodeFail["Broadcast ERROR; clear inFlight"]
    Decode -->|"ok"| WorkerCall["HTTP call to audio-worker with timeout"]
    WorkerCall -->|"200"| Complete["Persist COMPLETED with cache expiry"]
    WorkerCall -->|"timeout/5xx/503"| Failed["Persist FAILED; fallback text; retry allowed"]
    Failed --> Metrics["failedWork and admin logs"]
    Complete --> Metrics
    DecodeFail --> Metrics
```