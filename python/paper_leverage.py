#!/usr/bin/env python3
"""Devnet paper leverage: faucet claim -> open -> monitor -> close (Python). Test funds only.

Uses MCP tools paper_perp_positions, paper_perp_claim, paper_perp_open, paper_perp_close on
OpenGrid's free Solana paper leverage desk (reverse-engineered from Jupiter Perps on Solana devnet).

Defaults: claim 100 test USDC, SOL long, 100 USD collateral, 5x, TP/SL about 3% away, then close.
Flags: --market SOL|ETH|BTC  --side long|short  --collateral N  --leverage N  --claim N  --keep

Needs OPENGRID_API_KEY (scope write:paper). Without it, runs keyless discovery, explains how to
get a key, and exits 0.
"""

import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from opengrid_client import KEY_HELP, OpenGridMcpClient, call_tool_retry, tool_outcome  # noqa: E402
from perps_calculator import compute_perps  # noqa: E402


def flag(name, fallback):
    if name in sys.argv:
        i = sys.argv.index(name)
        if i + 1 < len(sys.argv):
            return sys.argv[i + 1]
    return fallback


def summary(js):
    if not isinstance(js, dict):
        return ""
    return json.dumps({k: v for k, v in js.items() if v is None or isinstance(v, (str, int, float, bool))})[:500]


def main() -> int:
    market = flag("--market", "SOL").upper()
    side = flag("--side", "long").lower()
    collateral = float(flag("--collateral", "100"))
    leverage = float(flag("--leverage", "5"))
    claim = float(flag("--claim", "100"))
    keep = "--keep" in sys.argv

    mcp = OpenGridMcpClient()
    mcp.initialize()
    err, _, _ = tool_outcome(mcp.call_tool("opengrid_start_here"))
    print(f"Keyless check: opengrid_start_here -> {'ERROR' if err else 'ok'}")
    if not os.environ.get("OPENGRID_API_KEY"):
        print("\n" + KEY_HELP)
        return 0

    err, text, before = call_tool_retry(mcp, "paper_perp_positions")
    if err:
        print("paper_perp_positions failed:", text[:300])
        return 1
    mark = float((before.get("prices") or {}).get(market) or 0)
    print(f"Desk before: USDC {before.get('usdcBalance')}, SOL {before.get('solBalance')}, open positions {len(before.get('positions') or [])}, {market} mark {mark}")
    print(f"Faucet allowance remaining: {json.dumps(before.get('allowance') or {})}")
    if mark > 0:
        est = compute_perps(market=market, side=side, entry=mark, collateral_usd=collateral, leverage=leverage)
        print(f"Offline estimate ({leverage:g}x {side}): liquidation ~{est['liquidation_price']:.4f}, distance {est['liquidation_distance_pct']:.3f}%, effective leverage {est['effective_leverage']:.2f}x")

    err, text, js = call_tool_retry(mcp, "paper_perp_claim", {"asset": "USDC", "amount": claim})
    print(f"paper_perp_claim {claim:g} test USDC -> {'ERROR: ' + text[:300] if err else 'ok ' + summary(js)}")

    args = {"symbol": market, "side": side, "collateral": "USDC", "collateralUsd": collateral, "leverage": leverage}
    tp = sl = None
    if mark > 0:
        tp = round(mark * (1.03 if side == "long" else 0.97), 4)
        sl = round(mark * (0.97 if side == "long" else 1.03), 4)
        args["takeProfitPrice"] = tp
        args["stopLossPrice"] = sl
    try:
        err, text, js = call_tool_retry(mcp, "paper_perp_open", args)
    except RuntimeError as exc:
        # The request timed out client-side; the devnet transaction may still have landed. Check the desk.
        print(f"paper_perp_open: {exc}; checking whether the position opened")
        _, _, chk = call_tool_retry(mcp, "paper_perp_positions")
        landed = [p for p in ((chk or {}).get("positions") or []) if str(p.get("symbol") or p.get("market") or "").upper() == market]
        if not landed:
            print("paper_perp_open did not land; retrying once")
            err, text, js = call_tool_retry(mcp, "paper_perp_open", args)
        else:
            err, text, js = False, "", {"note": "open landed after client timeout"}
    print(f"paper_perp_open {market} {side} {collateral:g} USD @ {leverage:g}x (TP {tp}, SL {sl}) -> {'ERROR: ' + text[:400] if err else 'ok ' + summary(js)}")
    if err:
        return 1

    err, text, during = call_tool_retry(mcp, "paper_perp_positions")
    positions = (during or {}).get("positions") or []
    pos = next((p for p in positions if str(p.get("symbol") or p.get("market") or "").upper() == market and str(p.get("side") or "").lower() == side), positions[0] if positions else None)
    if pos:
        keys = ("id", "positionId", "symbol", "market", "side", "leverage", "collateralUsd", "sizeUsd", "entryPrice", "markPrice", "liquidationPrice", "unrealizedPnlUsd", "takeProfitPrice", "stopLossPrice")
        print("Open position:", json.dumps({k: pos[k] for k in keys if k in pos}))
    else:
        print("paper_perp_positions ->", text[:600])

    if not keep:
        err, text, js = call_tool_retry(mcp, "paper_perp_close", {"symbol": market, "side": side})
        _, _, after = call_tool_retry(mcp, "paper_perp_positions")

        def still_open():
            return any(str(p.get("symbol") or p.get("market") or "").upper() == market and str(p.get("side") or "").lower() == side for p in ((after or {}).get("positions") or []))

        # Devnet confirmation can lag behind the close response; poll the desk before deciding.
        for _ in range(5):
            if not still_open():
                break
            time.sleep(6)
            _, _, after = call_tool_retry(mcp, "paper_perp_positions")
        if still_open():
            err, text, js = call_tool_retry(mcp, "paper_perp_close", {"symbol": market, "side": side})
            _, _, after = call_tool_retry(mcp, "paper_perp_positions")
        rc = 0
        if err and not still_open():
            print(f"paper_perp_close {market} {side} -> confirmed closed on the desk (the close response reported: {text[:120]})")
        else:
            print(f"paper_perp_close {market} {side} -> {'ERROR: ' + text[:300] if err else 'ok ' + summary(js)}")
        if still_open():
            print("  position still open after close attempts")
            rc = 1
        print(f"Desk after: USDC {(after or {}).get('usdcBalance')}, open positions {len((after or {}).get('positions') or [])}")
    else:
        print("--keep set: paper position left open")
    print("All funds above are devnet test funds. Paper results are practice, not a prediction of live results.")
    return 0 if keep else rc


if __name__ == "__main__":
    raise SystemExit(main())
