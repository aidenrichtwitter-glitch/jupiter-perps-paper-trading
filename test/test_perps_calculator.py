"""Unit tests for the offline perps calculator and MCP body parser."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "python"))
from perps_calculator import compute_perps, leverage_ladder  # noqa: E402
from opengrid_client import parse_mcp_body  # noqa: E402


class PerpsMathTests(unittest.TestCase):
    def test_10x_long_docs_example(self):
        r = compute_perps(leverage=10)
        self.assertAlmostEqual(r["position_size_usd"], 10000)
        self.assertAlmostEqual(r["open_fee_usd"], 6)
        self.assertAlmostEqual(r["effective_leverage"], 10.06, places=2)
        self.assertAlmostEqual(r["liquidation_price"], 135.39, places=3)
        self.assertAlmostEqual(r["liquidation_distance_pct"], 9.74, places=3)

    def test_short_symmetric(self):
        l = compute_perps(leverage=10, side="long")
        s = compute_perps(leverage=10, side="short")
        self.assertAlmostEqual(s["liquidation_price"], 164.61, places=3)
        self.assertAlmostEqual(s["liquidation_distance_pct"], l["liquidation_distance_pct"], places=9)

    def test_ladder(self):
        rows = leverage_ladder([5, 20, 100, 500])
        self.assertAlmostEqual(rows[0]["distance_pct"], 19.74, places=3)
        self.assertAlmostEqual(rows[1]["distance_pct"], 4.74, places=3)
        self.assertAlmostEqual(rows[2]["distance_pct"], 0.74, places=3)
        self.assertAlmostEqual(rows[3]["effective_leverage"], 714.29, places=2)
        self.assertTrue(rows[3]["liquidatable_at_open"])
        self.assertFalse(rows[0]["liquidatable_at_open"])

    def test_borrow(self):
        r = compute_perps(leverage=10, hours_held=24)
        self.assertAlmostEqual(r["borrow_per_hour_usd"], 0.1)
        self.assertAlmostEqual(r["borrow_usd"], 2.4)
        self.assertGreater(r["liquidation_price_after_borrow"], r["liquidation_price"])
        s = compute_perps(leverage=10, hours_held=24, side="short")
        self.assertLess(s["liquidation_price_after_borrow"], s["liquidation_price"])
        h = compute_perps(leverage=100, hours_held=168)
        self.assertAlmostEqual(h["borrow_pct_of_collateral"], 16.8, places=6)

    def test_pnl_docs_example(self):
        r = compute_perps(leverage=10, exit=153, hours_held=24)
        self.assertAlmostEqual(r["pnl"]["price_pnl_usd"], 200)
        self.assertAlmostEqual(r["pnl"]["net_pnl_usd"], 185.6)

    def test_short_pnl(self):
        r = compute_perps(side="short", leverage=10, exit=147, hours_held=0)
        self.assertAlmostEqual(r["pnl"]["net_pnl_usd"], 188)

    def test_tp_sl(self):
        r = compute_perps(leverage=10, take_profit_price=156, stop_loss_price=147, hours_held=24)
        self.assertAlmostEqual(r["take_profit"]["net_pnl_usd"], 385.6)
        self.assertAlmostEqual(r["stop_loss"]["net_pnl_usd"], -214.4)
        self.assertAlmostEqual(r["risk_reward"], 385.6 / 214.4)

    def test_bounds(self):
        for m in ("SOL", "ETH", "BTC"):
            self.assertEqual(compute_perps(market=m)["inputs"]["market"], m)
        for bad in ({"leverage": 501}, {"leverage": 0.5}, {"market": "DOGE"}, {"entry": 0}):
            with self.assertRaises(ValueError):
                compute_perps(**bad)

    def test_mcp_parser(self):
        self.assertEqual(len(parse_mcp_body('{"jsonrpc":"2.0","id":1,"result":{}}', "application/json")), 1)
        sse = parse_mcp_body('event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"ok":true}}\n\n', "text/event-stream")
        self.assertTrue(sse[0]["result"]["ok"])


if __name__ == "__main__":
    unittest.main()
