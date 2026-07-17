from __future__ import annotations

import importlib.util
import random
import sys
import unittest
from pathlib import Path


MODULE_PATH = Path(__file__).with_name("main.py")
SPEC = importlib.util.spec_from_file_location("bot_service_main", MODULE_PATH)
bot_service = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
sys.modules["bot_service_main"] = bot_service
SPEC.loader.exec_module(bot_service)


class BotSchedulerTest(unittest.TestCase):
    def test_interval_is_total_rate_split_across_bots(self) -> None:
        self.assertEqual(bot_service.per_bot_interval_seconds(60, 30), 30)
        self.assertIsNone(bot_service.per_bot_interval_seconds(0, 30))

    def test_chat_text_can_include_mir_prompt(self) -> None:
        text, used_mir = bot_service.make_chat_text(
            bot_index=2,
            sequence=7,
            rng=random.Random(1),
            mir_ratio=1.0,
        )

        self.assertTrue(used_mir)
        self.assertIn("[bot-002 #7]", text)
        self.assertIn("@Mir", text)

    def test_percentile_reports_latency_thresholds(self) -> None:
        samples = [10.0, 20.0, 30.0, 40.0, 50.0]

        self.assertEqual(bot_service.percentile(samples, 50), 30.0)
        self.assertEqual(bot_service.percentile(samples, 95), 50.0)
        self.assertEqual(bot_service.percentile([], 99), 0.0)
    def test_config_rejects_invalid_typing_range(self) -> None:
        config = bot_service.BotConfig(
            ws_url="ws://example:8887",
            bot_count=1,
            messages_per_minute=1,
            duration_seconds=1,
            mir_ratio=0,
            typing_min_ms=1000,
            typing_max_ms=100,
            stats_interval_seconds=1,
        )

        with self.assertRaises(ValueError):
            config.validate()


if __name__ == "__main__":
    unittest.main()