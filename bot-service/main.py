from __future__ import annotations

import asyncio
import json
import logging
import os
import random
import time
from statistics import mean
from dataclasses import dataclass, field
from typing import Any


logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
)
logger = logging.getLogger("bot-service")


CHAT_PROMPTS = (
    "checking server fanout",
    "hello from load client",
    "typing indicator pulse",
    "chat persistence sample",
    "latency test message",
    "broadcast path exercise",
    "client reconnect rehearsal",
    "status update from virtual client",
)

MIR_PROMPTS = (
    "@Mir summarize this server load test in one sentence",
    "@Mir give me a tiny health-check reply",
    "@Mir what should I watch in latency metrics",
    "@Mir answer with the word ready",
)


@dataclass(frozen=True)
class BotConfig:
    ws_url: str
    bot_count: int
    messages_per_minute: float
    duration_seconds: float
    mir_ratio: float
    typing_min_ms: int
    typing_max_ms: int
    stats_interval_seconds: float

    @classmethod
    def from_env(cls) -> "BotConfig":
        config = cls(
            ws_url=os.getenv("WS_URL", "ws://java-server:8887"),
            bot_count=_env_int("BOT_COUNT", 50),
            messages_per_minute=_env_float("MESSAGES_PER_MINUTE", 60.0),
            duration_seconds=_env_float("DURATION_SECONDS", 300.0),
            mir_ratio=_env_float("MIR_RATIO", 0.15),
            typing_min_ms=_env_int("TYPING_MIN_MS", 300),
            typing_max_ms=_env_int("TYPING_MAX_MS", 1800),
            stats_interval_seconds=_env_float("STATS_INTERVAL_SECONDS", 5.0),
        )
        config.validate()
        return config

    def validate(self) -> None:
        if self.bot_count <= 0:
            raise ValueError("BOT_COUNT must be greater than 0")
        if self.messages_per_minute < 0:
            raise ValueError("MESSAGES_PER_MINUTE must be 0 or greater")
        if not 0 <= self.mir_ratio <= 1:
            raise ValueError("MIR_RATIO must be between 0 and 1")
        if self.typing_min_ms < 0 or self.typing_max_ms < 0:
            raise ValueError("Typing delays must be 0 or greater")
        if self.typing_min_ms > self.typing_max_ms:
            raise ValueError("TYPING_MIN_MS must be less than or equal to TYPING_MAX_MS")
        if self.stats_interval_seconds <= 0:
            raise ValueError("STATS_INTERVAL_SECONDS must be greater than 0")


@dataclass
class Metrics:
    active_connections: int = 0
    messages_sent: int = 0
    messages_observed: int = 0
    mir_prompts_sent: int = 0
    reconnects: int = 0
    error_events: int = 0
    started_at: float = field(default_factory=time.monotonic)
    latencies_ms: list[float] = field(default_factory=list)
    pending_sent_at: dict[str, float] = field(default_factory=dict)


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        return int(raw)
    except ValueError as exc:
        raise ValueError(f"{name} must be an integer") from exc


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        return float(raw)
    except ValueError as exc:
        raise ValueError(f"{name} must be a number") from exc


def make_chat_text(bot_index: int, sequence: int, rng: random.Random, mir_ratio: float) -> tuple[str, bool]:
    use_mir = rng.random() < mir_ratio
    prompt = rng.choice(MIR_PROMPTS if use_mir else CHAT_PROMPTS)
    return f"[bot-{bot_index:03d} #{sequence}] {prompt}", use_mir


def per_bot_interval_seconds(messages_per_minute: float, bot_count: int) -> float | None:
    if messages_per_minute <= 0:
        return None
    return 60.0 * bot_count / messages_per_minute


def jittered_interval(base_seconds: float, rng: random.Random) -> float:
    return max(0.1, base_seconds * rng.uniform(0.65, 1.35))


async def receive_events(ws: Any, metrics: Metrics, bot_name: str) -> None:
    async for raw in ws:
        if not isinstance(raw, str):
            continue
        try:
            event = json.loads(raw)
        except json.JSONDecodeError:
            continue
        if event.get("event") == "ERROR":
            metrics.error_events += 1
            logger.warning("%s received ERROR event: %s", bot_name, event.get("detail", event))
        elif event.get("event") == "CHAT_MESSAGE":
            text = event.get("text", "")
            sent_at = metrics.pending_sent_at.pop(text, None)
            if sent_at is not None:
                metrics.messages_observed += 1
                metrics.latencies_ms.append((time.monotonic() - sent_at) * 1000)


async def run_bot(bot_index: int, config: BotConfig, metrics: Metrics, deadline: float | None) -> None:
    import websockets

    rng = random.Random(f"bot-{bot_index}-{time.time_ns()}")
    bot_name = f"bot-{bot_index:03d}"
    sequence = 0
    reconnect_delay = 0.5
    interval = per_bot_interval_seconds(config.messages_per_minute, config.bot_count)

    # Staggered startup: spread connections over time to avoid connection storm
    # This prevents overwhelming the server with simultaneous handshakes
    startup_stagger = min(30.0, config.bot_count * 0.03)
    await asyncio.sleep(rng.uniform(0, startup_stagger))

    while deadline is None or time.monotonic() < deadline:
        try:
            async with websockets.connect(config.ws_url, ping_interval=20, ping_timeout=20, open_timeout=30) as ws:
                await wait_for_connected(ws, bot_name, timeout=30)
                await ws.send(json.dumps({"action": "IDENTIFY", "kind": "CLIENT"}))
                metrics.active_connections += 1
                reconnect_delay = 0.5
                logger.info("%s connected", bot_name)

                receiver = asyncio.create_task(receive_events(ws, metrics, bot_name))
                try:
                    if interval is None:
                        await sleep_until_deadline(deadline)
                    else:
                        await asyncio.sleep(rng.uniform(0, min(interval, 2.0)))
                        while deadline is None or time.monotonic() < deadline:
                            sequence += 1
                            text, used_mir = make_chat_text(bot_index, sequence, rng, config.mir_ratio)
                            await ws.send(json.dumps({"action": "TYPING", "typing": True}))
                            await asyncio.sleep(rng.uniform(config.typing_min_ms, config.typing_max_ms) / 1000)
                            await ws.send(json.dumps({"action": "TYPING", "typing": False}))
                            metrics.pending_sent_at[text] = time.monotonic()

                            await ws.send(json.dumps({"action": "SEND_CHAT", "text": text}))
                            metrics.messages_sent += 1
                            if used_mir:
                                metrics.mir_prompts_sent += 1
                            await asyncio.sleep(jittered_interval(interval, rng))
                finally:
                    receiver.cancel()
                    await asyncio.gather(receiver, return_exceptions=True)
                    metrics.active_connections = max(0, metrics.active_connections - 1)
                    logger.info("%s disconnected", bot_name)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            metrics.reconnects += 1
            logger.warning("%s connection failed: %s", bot_name, exc)
            await asyncio.sleep(reconnect_delay)
            reconnect_delay = min(reconnect_delay * 2, 15.0)


async def wait_for_connected(ws: Any, bot_name: str, timeout: float = 10.0) -> None:
    raw = await asyncio.wait_for(ws.recv(), timeout=timeout)
    event = json.loads(raw)
    if event.get("event") != "CONNECTED":
        raise RuntimeError(f"{bot_name} expected CONNECTED event, got {event}")


async def sleep_until_deadline(deadline: float | None) -> None:
    if deadline is None:
        while True:
            await asyncio.sleep(3600)
    remaining = deadline - time.monotonic()
    if remaining > 0:
        await asyncio.sleep(remaining)


def percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, round((pct / 100) * (len(ordered) - 1))))
    return ordered[index]


def throughput_per_second(metrics: Metrics) -> float:
    elapsed = max(0.001, time.monotonic() - metrics.started_at)
    return metrics.messages_observed / elapsed


async def report_metrics(metrics: Metrics, config: BotConfig, deadline: float | None) -> None:
    while deadline is None or time.monotonic() < deadline:
        logger.info(
            "stats | active=%d | sent=%d | observed=%d | throughput=%.2f msg/s | p50=%.2fms | p95=%.2fms | p99=%.2fms | mir_prompts=%d | reconnects=%d | errors=%d",
            metrics.active_connections,
            metrics.messages_sent,
            metrics.messages_observed,
            throughput_per_second(metrics),
            percentile(metrics.latencies_ms, 50),
            percentile(metrics.latencies_ms, 95),
            percentile(metrics.latencies_ms, 99),
            metrics.mir_prompts_sent,
            metrics.reconnects,
            metrics.error_events,
        )
        await asyncio.sleep(config.stats_interval_seconds)


async def run_load_test(config: BotConfig) -> None:
    metrics = Metrics()
    deadline = None if config.duration_seconds <= 0 else time.monotonic() + config.duration_seconds
    logger.info(
        "starting load test | ws_url=%s | bots=%d | mpm=%.2f | duration=%.1fs | mir_ratio=%.2f",
        config.ws_url,
        config.bot_count,
        config.messages_per_minute,
        config.duration_seconds,
        config.mir_ratio,
    )

    tasks = [asyncio.create_task(run_bot(i + 1, config, metrics, deadline)) for i in range(config.bot_count)]
    tasks.append(asyncio.create_task(report_metrics(metrics, config, deadline)))
    try:
        await asyncio.gather(*tasks)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        logger.info(
            "finished | sent=%d | observed=%d | throughput=%.2f msg/s | avg=%.2fms | p50=%.2fms | p95=%.2fms | p99=%.2fms | mir_prompts=%d | reconnects=%d | errors=%d",
            metrics.messages_sent,
            metrics.messages_observed,
            throughput_per_second(metrics),
            mean(metrics.latencies_ms) if metrics.latencies_ms else 0.0,
            percentile(metrics.latencies_ms, 50),
            percentile(metrics.latencies_ms, 95),
            percentile(metrics.latencies_ms, 99),
            metrics.mir_prompts_sent,
            metrics.reconnects,
            metrics.error_events,
        )


def main() -> None:
    config = BotConfig.from_env()
    asyncio.run(run_load_test(config))


if __name__ == "__main__":
    main()
