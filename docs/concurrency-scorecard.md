# Concurrency Scorecard

| Question | Mechanism used | Evidence |
| --- | --- | --- |
| Thread-safe? | `ConcurrentHashMap` for in-flight work and typing state; `AtomicInteger` metrics; synchronized SQLite methods. | `App.java` state fields and `Database` methods. |
| Visibility guaranteed? | Atomic counters, volatile latency fields, concurrent collections, synchronized DB methods. | Admin `STATS_UPDATE` reads current state. |
| Deadlock-free? | No nested application locks; DB methods synchronize only around one SQLite connection; executor tasks do not wait on each other while holding DB lock. | Code review of `Database` and executor submissions. |
| Liveness guaranteed? | Decode timeout, HTTP timeout, connection-lost timeout, bounded executor backpressure, retryable FAILED state. | `DECODE_TIMEOUT`, `.orTimeout`, `setConnectionLostTimeout`, `markFailed`. |
| Bounded resources? | Java executors use bounded `LinkedBlockingQueue`; audio worker uses bounded semaphore admission; Docker resource profile limits GPU-heavy workers. | `decodeExecutor`, `dispatchExecutor`, `ioExecutor`, `INFERENCE_QUEUE_CAPACITY`. |
| Failure recovery path? | Worker failures emit fallback text, persist `FAILED`, remove `inFlight`, and allow retry on next request. | `transcribeAndFinalize`, `handleTranscribeRequest`. |
| Observable? | Admin stats include active clients, transcription counts, worker latency, queue depths, delayed work, failed work, in-flight work. | `sendStatsTo`; bot-service p50/p95/p99 output. |