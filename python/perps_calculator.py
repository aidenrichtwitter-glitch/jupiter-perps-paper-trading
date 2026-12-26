#!/usr/bin/env python3
"""Jupiter Perps Liquidation, Margin, Borrow-Rate & PnL Calculator (offline, standard library only).

Formulas follow the OpenGrid docs:
https://docs.opengrid.us/articles/108-jupiter-perps-funding-borrow-fees-liquidation-devnet-paper-testing.html
https://docs.opengrid.us/tools/grid-and-perps-formula-cheat-sheet.html

  position size       = collateral x leverage
  open fee            = position size x open fee rate
  effective leverage  = position size / (collateral - open fee)
  Long  liquidation   = entry x (1 - 1/effective leverage + maintenance margin ratio)
  Short liquidation   = entry x (1 + 1/effective leverage - maintenance margin ratio)
  borrow cost         = position size x hourly borrow rate x hours held
  net PnL             = price PnL - open fee - close fee - accrued borrow - price impact

Educational estimates on your inputs. The quote preview on the paper leverage desk is the
reference for a specific position. Not a backtest, forecast or performance claim.
"""

from __future__ import annotations

import argparse
import json
from typing import Any, Dict, List, Optional

MARKETS = ("SOL", "ETH", "BTC")
MAX_LEVERAGE = 500

DEFAULTS: Dict[str, Any] = {
    "market": "SOL",
    "side": "long",
    "entry": 150.0,
    "collateral_usd": 1000.0,
    "leverage": 10.0,
    "fee_pct": 0.06,
    "maintenance_margin_ratio": 0.002,
    "hourly_borrow_rate_pct": 0.001,
    "hours_held": 24.0,
    "exit": None,
    "price_impact_usd": 0.0,
    "take_profit_price": None,
    "stop_loss_price": None,
}


def _liq(side: str, entry: float, size: float, backing: float, mmr: float) -> float:
    eff = size / backing
    return entry * (1 - 1 / eff + mmr) if side == "long" else entry * (1 + 1 / eff - mmr)


def _dist(side: str, entry: float, liq: float) -> float:
    return (entry - liq) / entry * 100 if side == "long" else (liq - entry) / entry * 100


def _net_at(p: Dict[str, Any], exit_price: float, borrow: float, open_fee: float, size: float) -> Dict[str, float]:
    if p["side"] == "long":
        price_pnl = size * (exit_price - p["entry"]) / p["entry"]
    else:
        price_pnl = size * (p["entry"] - exit_price) / p["entry"]
    close_fee = size * p["fee_pct"] / 100
    return {"price_pnl_usd": price_pnl, "net_pnl_usd": price_pnl - open_fee - close_fee - borrow - p["price_impact_usd"]}


def compute_perps(**overrides: Any) -> Dict[str, Any]:
    p = dict(DEFAULTS)
    for k, v in overrides.items():
        if k not in p:
            raise ValueError(f"unknown input {k}")
        if v is not None:
            p[k] = v
    p["market"] = str(p["market"]).upper()
    p["side"] = str(p["side"]).lower()
    if p["market"] not in MARKETS:
        raise ValueError("market must be SOL, ETH or BTC")
    if p["side"] not in ("long", "short"):
        raise ValueError("side must be long or short")
    if not p["entry"] > 0:
        raise ValueError("entry must be > 0")
    if not p["collateral_usd"] > 0:
        raise ValueError("collateral_usd must be > 0")
    if not (1 <= p["leverage"] <= MAX_LEVERAGE):
        raise ValueError(f"leverage must be between 1 and {MAX_LEVERAGE}")
    for k in ("fee_pct", "maintenance_margin_ratio", "hourly_borrow_rate_pct", "hours_held", "price_impact_usd"):
        if p[k] < 0:
            raise ValueError(f"{k} must be >= 0")

    size = p["collateral_usd"] * p["leverage"]
    open_fee = size * p["fee_pct"] / 100
    backing0 = p["collateral_usd"] - open_fee
    if not backing0 > 0:
        raise ValueError("open fee consumes all collateral")
    liq = _liq(p["side"], p["entry"], size, backing0, p["maintenance_margin_ratio"])
    dist = _dist(p["side"], p["entry"], liq)

    borrow_per_hour = size * p["hourly_borrow_rate_pct"] / 100
    borrow = borrow_per_hour * p["hours_held"]
    backing_t = backing0 - borrow
    if backing_t > 0:
        liq_t = _liq(p["side"], p["entry"], size, backing_t, p["maintenance_margin_ratio"])
        dist_t = _dist(p["side"], p["entry"], liq_t)
    else:
        liq_t, dist_t = p["entry"], 0.0

    backing_at_liq = size * p["maintenance_margin_ratio"]
    if backing0 <= backing_at_liq:
        borrow_only = 0.0
    elif borrow_per_hour > 0:
        borrow_only = (backing0 - backing_at_liq) / borrow_per_hour
    else:
        borrow_only = None

    res: Dict[str, Any] = {
        "inputs": p,
        "position_size_usd": size,
        "quantity": size / p["entry"],
        "open_fee_usd": open_fee,
        "close_fee_usd": open_fee,
        "effective_leverage": size / backing0,
        "liquidation_price": liq,
        "liquidation_distance_pct": dist,
        "liquidatable_at_open": dist <= 0,
        "borrow_per_hour_usd": borrow_per_hour,
        "borrow_usd": borrow,
        "borrow_pct_of_collateral": borrow / p["collateral_usd"] * 100,
        "liquidation_price_after_borrow": liq_t,
        "liquidation_distance_after_borrow_pct": dist_t,
        "borrow_only_liquidation_hours": borrow_only,
    }
    if p["exit"] is not None:
        if not p["exit"] > 0:
            raise ValueError("exit must be > 0")
        n = _net_at(p, p["exit"], borrow, open_fee, size)
        res["pnl"] = {"exit": p["exit"], **n, "net_pnl_pct_of_collateral": n["net_pnl_usd"] / p["collateral_usd"] * 100}
    if p["take_profit_price"] is not None:
        res["take_profit"] = {"price": p["take_profit_price"], "net_pnl_usd": _net_at(p, p["take_profit_price"], borrow, open_fee, size)["net_pnl_usd"]}
    if p["stop_loss_price"] is not None:
        res["stop_loss"] = {"price": p["stop_loss_price"], "net_pnl_usd": _net_at(p, p["stop_loss_price"], borrow, open_fee, size)["net_pnl_usd"]}
    if "take_profit" in res and "stop_loss" in res and res["stop_loss"]["net_pnl_usd"] < 0:
        res["risk_reward"] = res["take_profit"]["net_pnl_usd"] / abs(res["stop_loss"]["net_pnl_usd"])
    return res


def leverage_ladder(leverages: List[float], **base: Any) -> List[Dict[str, Any]]:
    rows = []
    for lev in leverages:
        l = compute_perps(**{**base, "leverage": lev, "side": "long"})
        s = compute_perps(**{**base, "leverage": lev, "side": "short"})
        rows.append({
            "leverage": lev,
            "effective_leverage": l["effective_leverage"],
            "long_liquidation": l["liquidation_price"],
            "short_liquidation": s["liquidation_price"],
            "distance_pct": l["liquidation_distance_pct"],
            "liquidatable_at_open": l["liquidatable_at_open"],
            "borrow_per_hour_usd": l["borrow_per_hour_usd"],
        })
    return rows


def format_perps(r: Dict[str, Any], ladder: List[Dict[str, Any]]) -> str:
    p = r["inputs"]
    L = ["Jupiter Perps Liquidation, Margin, Borrow-Rate & PnL Calculator (offline estimates)"]
    L.append(f"{p['market']} {p['side']} | entry {p['entry']:g} | collateral {p['collateral_usd']:g} USD | leverage {p['leverage']:g}x")
    L.append(f"Position size: {r['position_size_usd']:.2f} USD ({r['quantity']:.6f} {p['market']})")
    L.append(f"Open fee: {r['open_fee_usd']:.4f} USD ({p['fee_pct']:g}% of size) | effective leverage after fee: {r['effective_leverage']:.2f}x")
    note = "  (at or past liquidation at open with these inputs)" if r["liquidatable_at_open"] else ""
    L.append(f"Liquidation price: {r['liquidation_price']:.4f} | distance from entry: {r['liquidation_distance_pct']:.4f}%{note}")
    L.append(f"Borrow: {r['borrow_per_hour_usd']:.4f} USD/hour -> {r['borrow_usd']:.4f} USD over {p['hours_held']:g} h ({r['borrow_pct_of_collateral']:.4f}% of collateral)")
    L.append(f"Liquidation after {p['hours_held']:g} h of borrow: {r['liquidation_price_after_borrow']:.4f} | distance {r['liquidation_distance_after_borrow_pct']:.4f}%")
    if r["borrow_only_liquidation_hours"] is not None:
        L.append(f"Borrow alone would reach liquidation after ~{r['borrow_only_liquidation_hours']:.1f} h if price never moved")
    if "pnl" in r:
        q = r["pnl"]
        L.append(f"PnL at exit {q['exit']:g}: price PnL {q['price_pnl_usd']:.4f} | net PnL {q['net_pnl_usd']:.4f} USD ({q['net_pnl_pct_of_collateral']:.4f}% of collateral)")
    if "take_profit" in r:
        L.append(f"Take profit {r['take_profit']['price']:g}: net PnL {r['take_profit']['net_pnl_usd']:.4f} USD")
    if "stop_loss" in r:
        L.append(f"Stop loss {r['stop_loss']['price']:g}: net PnL {r['stop_loss']['net_pnl_usd']:.4f} USD")
    if "risk_reward" in r:
        L.append(f"Reward/risk: {r['risk_reward']:.3f}")
    L.append("")
    L.append(f"Leverage ladder ({p['market']}, entry {p['entry']:g}, collateral {p['collateral_usd']:g}, fee {p['fee_pct']:g}%, maintenance {p['maintenance_margin_ratio']:g})")
    L.append(f"{'leverage':<10}{'eff.lev':<10}{'long liq':<12}{'short liq':<12}{'distance%':<12}{'borrow/hour':<13}note")
    for row in ladder:
        flag = "at/past liquidation at open" if row["liquidatable_at_open"] else ""
        lev = f"{row['leverage']:g}x"
        eff = f"{row['effective_leverage']:.2f}x"
        L.append(f"{lev:<10}{eff:<10}{row['long_liquidation']:<12.4f}{row['short_liquidation']:<12.4f}{row['distance_pct']:<12.4f}{row['borrow_per_hour_usd']:<13.4f}{flag}")
    return "\n".join(L)


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="Offline Jupiter Perps liquidation, margin, borrow and PnL calculator")
    ap.add_argument("--market", choices=list(MARKETS) + [m.lower() for m in MARKETS])
    ap.add_argument("--side", choices=["long", "short"])
    ap.add_argument("--entry", type=float)
    ap.add_argument("--collateral", type=float, dest="collateral_usd")
    ap.add_argument("--leverage", type=float)
    ap.add_argument("--fee", type=float, dest="fee_pct")
    ap.add_argument("--maintenance", type=float, dest="maintenance_margin_ratio")
    ap.add_argument("--borrow-rate", type=float, dest="hourly_borrow_rate_pct")
    ap.add_argument("--hours", type=float, dest="hours_held")
    ap.add_argument("--exit", type=float)
    ap.add_argument("--price-impact", type=float, dest="price_impact_usd")
    ap.add_argument("--tp", type=float, dest="take_profit_price")
    ap.add_argument("--sl", type=float, dest="stop_loss_price")
    ap.add_argument("--ladder", default="5,20,100,500")
    ap.add_argument("--json", action="store_true")
    a = vars(ap.parse_args(argv))
    as_json = a.pop("json")
    try:
        ladder_levels = [float(x) for x in a.pop("ladder").split(",")]
        res = compute_perps(**a)
        base = {k: v for k, v in a.items() if k in ("market", "entry", "collateral_usd", "fee_pct", "maintenance_margin_ratio", "hourly_borrow_rate_pct")}
        ladder = leverage_ladder(ladder_levels, **base)
    except ValueError as e:
        ap.error(str(e))
    if as_json:
        print(json.dumps({"position": res, "ladder": ladder}, indent=2))
    else:
        print(format_perps(res, ladder))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
