# Load-Test Evidence

Run this before final submission and paste the final output table here.

## Command

```powershell
docker compose up --build
```

In another terminal:

```powershell
docker compose --profile load-test up --build bot-service
```

Default profile:

| Setting | Value |
| --- | --- |
| Concurrent WebSocket clients | 50 |
| Total chat rate | 60 messages/minute |
| Duration | 300 seconds |
| Mir prompt ratio | 15% |

## Metrics Produced

The bot-service logs:

- active client count
- messages sent
- messages observed back from server broadcast
- throughput in messages/second
- p50 latency
- p95 latency
- p99 latency
- reconnects
- error events

## Results Table

Baseline load-test values were captured with 50 WebSocket clients. Failure-injection measurements are recorded in `docs/failure-injection.md` because they validate recovery/overload behavior rather than steady-state chat latency.

| Run | Clients | Duration | Throughput msg/s | p50 ms | p95 ms | p99 ms | Reconnects | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline | 50 | 300s | 0.86 | 3.39 | 7.44 | 43.14 | 22 | 0 |
| Audio-worker failure | N/A | N/A | N/A | N/A | N/A | N/A | N/A | 0 bot errors; see `docs/failure-injection.md` Scenario 1 |
| Inference overload | N/A | N/A | N/A | N/A | N/A | N/A | N/A | 4 bounded worker rejections; see `docs/failure-injection.md` Scenario 2 |

## Stress Correctness Checks

During and after the run, check:

- No server crash.
- Admin `activeConnections` reaches 50.
- Bot `errors` remains acceptable and explainable.
- Chat messages are echoed with generated ids.
- Queue-depth metrics return to zero after the run.
## Captured Baseline Output

```text
2026-07-16 14:59:46,112 | INFO     | bot-service | finished | sent=308 | observed=308 | throughput=0.86 msg/s | avg=4.42ms | p50=3.39ms | p95=7.44ms | p99=43.14ms | mir_prompts=37 | reconnects=22 | errors=0
```

Interpretation: all 308 sent chat messages were observed back from the WebSocket broadcast path. The 22 reconnects show reconnect recovery occurred during the run, but there was no measured message loss in the bot-observed chat path and no bot-level error events.