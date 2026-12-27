# Jupiter Perps Paper Trading: Free Solana Devnet Paper Leverage Toolkit

[![Perps math tests + keyless MCP smoke](https://github.com/aidenrichtwitter-glitch/jupiter-perps-paper-trading/actions/workflows/smoke.yml/badge.svg)](https://github.com/aidenrichtwitter-glitch/jupiter-perps-paper-trading/actions/workflows/smoke.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](package.json)
[![Python](https://img.shields.io/badge/python-%3E%3D3.9-blue)](python/)
[![npm opengrid-mcp](https://img.shields.io/npm/v/opengrid-mcp?label=npm%20opengrid-mcp&color=cb3837)](https://www.npmjs.com/package/opengrid-mcp)
[![PyPI opengrid-sdk](https://img.shields.io/pypi/v/opengrid-sdk?label=PyPI%20opengrid-sdk&color=3775a9)](https://pypi.org/project/opengrid-sdk/)

A **Jupiter Perps paper trading** toolkit for **Solana paper leverage trading** on devnet. It includes an offline **Jupiter Perps liquidation, margin, borrow-rate and PnL calculator** in TypeScript and Python, and runnable scripts that claim the devnet faucet and open, monitor and close a paper leveraged position through the hosted [OpenGrid](https://opengrid.us) MCP server.

OpenGrid's paper leverage desk is **completely free** and is a paper leverage system **reverse-engineered from Jupiter Perps on Solana devnet**: **SOL, ETH and BTC**, long or short, **up to 500x**, marked to the live price, with a **daily faucet of up to 10,000 test USDC or 100 test SOL**. It uses devnet test funds, so there is **zero wallet risk**, and no wallet private key is needed.

- Paper trading: https://opengrid.us/paper-trading
- Paper leverage desk: https://opengrid.us/paper-leverage
- Platform: https://opengrid.us
- Guide: [Jupiter Perps paper trading: free devnet simulator](https://docs.opengrid.us/articles/92-free-solana-paper-leverage-jupiter-perps-devnet.html)
- Hosted MCP endpoint: `https://mcp.opengrid.us/mcp`

## Install via npm or PyPI

To talk to the hosted OpenGrid MCP server (`https://mcp.opengrid.us/mcp`, 52 MCP tools: 3 keyless, 49 require `X-API-Key`) from a client or script without cloning this repo:

- npm: [opengrid-mcp](https://www.npmjs.com/package/opengrid-mcp), run `npx -y opengrid-mcp` (stdio bridge for Claude Desktop and Windsurf, plus a JavaScript client). Check connectivity with `npx -y opengrid-mcp --check`.
- PyPI: [opengrid-sdk](https://pypi.org/project/opengrid-sdk/), install with `pip install opengrid-sdk` (zero-dependency Python client).

Setup details: [MCP quickstart](https://docs.opengrid.us/mcp-quickstart.html#packages).

## Contents

- [Why this repo](#why-this-repo)
- [Quickstart](#quickstart)
- [Liquidation, margin, borrow and PnL calculator](#jupiter-perps-liquidation-margin-borrow-rate--pnl-calculator)
- [Worked leverage table](#worked-leverage-table-5x-20x-100x-500x)
- [Devnet paper leverage quickstart (MCP)](#devnet-paper-leverage-quickstart-mcp)
- [Connect Cursor, Claude Desktop or VS Code](#connect-cursor-claude-desktop-or-vs-code)
- [Architecture](#architecture)
- [How this fits with lattice and jup-perps-pnl](#how-this-fits-with-lattice-and-jup-perps-pnl)
- [FAQ](#faq)
- [Related OpenGrid open-source tools](#related-opengrid-open-source-tools)

## Why this repo

- **Practice leverage with test funds.** Claim devnet test USDC or test SOL, open longs or shorts on SOL, ETH or BTC, set take-profit and stop-loss brackets, and close.
- **See liquidation before you open.** The calculator estimates position size, open fee, effective leverage after the fee, liquidation price and distance, hourly borrow cost, borrow drag on liquidation over time, and net PnL.
- **Jupiter Perps devnet simulator mechanics.** Pool-based perps charge an hourly borrow fee on position size instead of funding payments between longs and shorts, and the calculator models that borrow cost.
- **Agent-ready.** Keyless MCP discovery, Cursor / Claude Desktop / VS Code configs, TypeScript and Python examples.
- **Tested.** CI runs the perps math unit tests in both languages and a live keyless smoke test against `https://mcp.opengrid.us/mcp`, with no secrets.

## Quickstart

```bash
git clone https://github.com/aidenrichtwitter-glitch/jupiter-perps-paper-trading.git
cd jupiter-perps-paper-trading

# 1. Offline calculator (Python, standard library only)
python3 python/perps_calculator.py --market SOL --side long --entry 150 --collateral 1000 --leverage 10 --exit 153

# 2. Same calculator in TypeScript (Node 18+)
npm install
npm run build
npm run calc -- --market ETH --side short --entry 1575 --leverage 20

# 3. Keyless MCP discovery (no API key)
npm run discover
python3 python/keyless_discovery.py
bash scripts/quickstart.sh
```

## Jupiter Perps Liquidation, Margin, Borrow-Rate & PnL Calculator

Formulas follow the [Jupiter Perps borrow fees and liquidation guide](https://docs.opengrid.us/articles/108-jupiter-perps-funding-borrow-fees-liquidation-devnet-paper-testing.html) and the [formula cheat sheet](https://docs.opengrid.us/tools/grid-and-perps-formula-cheat-sheet.html):

```text
position size       = collateral x leverage
open fee            = position size x open fee rate
effective leverage  = position size / (collateral - open fee)
Long  liquidation   = entry x (1 - 1 / effective leverage + maintenance margin ratio)
Short liquidation   = entry x (1 + 1 / effective leverage - maintenance margin ratio)
distance (%)        = distance from entry to liquidation / entry x 100
borrow cost         = position size x hourly borrow rate x hours held
net PnL             = price PnL - open fee - close fee - accrued borrow - price impact
```

Accrued borrow reduces the collateral backing the position, so the calculator also recomputes the liquidation price after the chosen holding time.

Default output (recorded from `python3 python/perps_calculator.py --exit 153`):

```text
Jupiter Perps Liquidation, Margin, Borrow-Rate & PnL Calculator (offline estimates)
SOL long | entry 150 | collateral 1000 USD | leverage 10x
Position size: 10000.00 USD (66.666667 SOL)
Open fee: 6.0000 USD (0.06% of size) | effective leverage after fee: 10.06x
Liquidation price: 135.3900 | distance from entry: 9.7400%
Borrow: 0.1000 USD/hour -> 2.4000 USD over 24 h (0.2400% of collateral)
Liquidation after 24 h of borrow: 135.4260 | distance 9.7160%
Borrow alone would reach liquidation after ~9740.0 h if price never moved
PnL at exit 153: price PnL 200.0000 | net PnL 185.6000 USD (18.5600% of collateral)

Leverage ladder (SOL, entry 150, collateral 1000, fee 0.06%, maintenance 0.002)
leverage  eff.lev   long liq    short liq   distance%   borrow/hour  note
5x        5.02x     120.3900    179.6100    19.7400     0.0500
20x       20.24x    142.8900    157.1100    4.7400      0.2000
100x      106.38x   148.8900    151.1100    0.7400      1.0000
500x      714.29x   150.0900    149.9100    -0.0600     5.0000       at/past liquidation at open
```

| Option | Meaning | Default |
| --- | --- | --- |
| `--market` | `SOL`, `ETH` or `BTC` | `SOL` |
| `--side` | `long` or `short` | `long` |
| `--entry` | Entry price | 150 |
| `--collateral` | Collateral in USD | 1000 |
| `--leverage` | 1 to 500 | 10 |
| `--fee` | Open/close fee on position size, percent | 0.06 (illustrative) |
| `--maintenance` | Maintenance margin ratio, fraction of size | 0.002 (illustrative) |
| `--borrow-rate` | Hourly borrow rate on position size, percent | 0.001 (illustrative) |
| `--hours` | Hours held, for borrow cost | 24 |
| `--exit` | Exit price for PnL | none |
| `--tp`, `--sl` | Take-profit and stop-loss prices | none |
| `--price-impact` | Price impact cost in USD | 0 |
| `--ladder` | Comma-separated leverage rows | 5,20,100,500 |
| `--json` | JSON output | off |

The fee, maintenance margin and borrow rate defaults are illustrative inputs used in the OpenGrid docs examples, not current protocol values. Replace them with the values shown in your quote preview.

Library use:

```ts
import { computePerps } from "./dist/src/perps-calculator.js";
const r = computePerps({ market: "BTC", side: "short", entry: 49400, collateralUsd: 500, leverage: 20, exit: 48000 });
console.log(r.liquidationPrice, r.pnl?.netPnlUsd);
```

```python
from python.perps_calculator import compute_perps
r = compute_perps(market="BTC", side="short", entry=49400, collateral_usd=500, leverage=20, exit=48000)
print(r["liquidation_price"], r["pnl"]["net_pnl_usd"])
```

## Worked leverage table (5x / 20x / 100x / 500x)

SOL long, entry 150, collateral 1,000 USD, illustrative open fee 0.06%, maintenance margin ratio 0.002, hourly borrow rate 0.001%:

| Leverage | Position size | Open fee | Effective leverage | Long liquidation | Short liquidation | Distance from entry | Borrow per hour |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 5x | 5,000 USD | 3.00 USD | 5.02x | 120.39 | 179.61 | 19.74% | 0.05 USD |
| 20x | 20,000 USD | 12.00 USD | 20.24x | 142.89 | 157.11 | 4.74% | 0.20 USD |
| 100x | 100,000 USD | 60.00 USD | 106.38x | 148.89 | 151.11 | 0.74% | 1.00 USD |
| 500x | 500,000 USD | 300.00 USD | 714.29x | 150.09 | 149.91 | -0.06% | 5.00 USD |

At 500x with these illustrative inputs, the open fee uses 30% of the collateral and the formula puts liquidation on the wrong side of entry, which means the position would be at or past liquidation when opened. The desk supports up to 500x; check the liquidation price in the quote preview before using very high leverage. All numbers are formula outputs on example inputs, not trading results.

## Devnet paper leverage quickstart (MCP)

`tools/list` on the hosted MCP server works without a key. Three tools run without a key: `opengrid_start_here`, `agent_search` and `agent_signup_challenge`. Every other tool needs an `X-API-Key`.

1. **Keyless discovery:** `npm run discover`.
2. **Get an Agent API key:** `npm run signup` solves the proof-of-work signup challenge and prints a key once, or create one at https://opengrid.us under Settings -> Agent API keys. Then `export OPENGRID_API_KEY=ogk_live_...`.
3. **Claim, open, monitor, close:** `npm run paper-leverage` or `python3 python/paper_leverage.py`.

| Step | MCP tool | Arguments used by the example |
| --- | --- | --- |
| Desk state | `paper_perp_positions` | none; returns balances, open positions, live prices, faucet allowance |
| Faucet | `paper_perp_claim` | `asset: "USDC"`, `amount: 100` (daily faucet up to 10,000 test USDC or 100 test SOL) |
| Open | `paper_perp_open` | `symbol: "SOL"`, `side: "long"`, `collateral: "USDC"`, `collateralUsd: 100`, `leverage: 5`, `takeProfitPrice`, `stopLossPrice` |
| Monitor | `paper_perp_positions` | entry, mark, liquidation price, size |
| Close | `paper_perp_close` | `symbol: "SOL"`, `side: "long"` (skip with `--keep`) |

Flags: `--market SOL|ETH|BTC`, `--side long|short`, `--collateral N`, `--leverage N`, `--claim N`, `--keep`.

The public Solana devnet RPC can be busy, and devnet transactions can occasionally expire before confirmation. The examples retry busy responses, and after closing they re-read the desk to confirm the position is gone.

Sample run (recorded live, devnet test funds):

```text
Keyless check: opengrid_start_here -> ok
Desk before: USDC 398.81663, SOL 0.05078795, open positions 0, SOL mark 60.159462
Faucet allowance remaining: {"usdcRemaining": 9600, "solRemaining": 100}
Offline estimate (5x long): liquidation ~48.2840, distance 19.740%, effective leverage 5.02x
  paper_perp_claim: devnet RPC busy, retrying in 8s (1/5)
paper_perp_claim 100 test USDC -> ok {"success": true, "signature": "5jPRHtLVd8yxBxvtQ7YQjKhMTJxe3T458Wu5hykdenVWQnYXAAqF4uLWFV1MwHrV5DPm1MuSHVJgcN6AyEaZfTGk", "amount": 100}
paper_perp_open: network timeout or error calling MCP tools/call: The read operation timed out; checking whether the position opened
paper_perp_open SOL long 100 USD @ 5x (TP 61.9642, SL 58.3547) -> ok {"note": "open landed after client timeout"}
Open position: {"id": "F6PA1mFM73espSDEk5NKU8wW6CALVXJKvBBV34ZRLhjJ", "symbol": "SOL", "side": "long", "leverage": 5.0000999987807475, "collateralUsd": 99.651215, "sizeUsd": 498.26604, "entryPrice": 60.140029, "markPrice": 60.167339, "liquidationPrice": 48.23254381037197}
  paper_perp_close: devnet RPC busy, retrying in 8s (1/5)
paper_perp_close SOL long -> ok {"success": true, "signature": "8vgLf6CK2RBKfdiXyp46SW1yQN3DNK5JUwoes6oqXiXBLs1xpnQwhb2Yj2xJp3FxaAgxZUrXB1XXGDxmx3KxjLT"}
Desk after: USDC 598.440165, open positions 0
All funds above are devnet test funds. Paper results are practice, not a prediction of live results.
```

The desk's liquidation price for the 5x long (about 48.23 at entry about 60.14) matches the offline estimate of about 19.7% distance.

Without a key, the script runs the keyless check, explains how to get a key, and exits cleanly.

## Connect Cursor, Claude Desktop or VS Code

Cursor (`.cursor/mcp.json`), from [`configs/cursor.mcp.json`](configs/cursor.mcp.json):

```json
{
  "mcpServers": {
    "opengrid": {
      "url": "https://mcp.opengrid.us/mcp"
    }
  }
}
```

Cursor with a key, from [`configs/cursor.mcp.with-key.json`](configs/cursor.mcp.with-key.json):

```json
{
  "mcpServers": {
    "opengrid": {
      "url": "https://mcp.opengrid.us/mcp",
      "headers": { "X-API-Key": "${env:OPENGRID_API_KEY}" }
    }
  }
}
```

Claude Desktop, from [`configs/claude_desktop_config.json`](configs/claude_desktop_config.json) (keyed variant: [`configs/claude_desktop_config.with-key.json`](configs/claude_desktop_config.with-key.json)):

```json
{
  "mcpServers": {
    "opengrid": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://mcp.opengrid.us/mcp"]
    }
  }
}
```

VS Code (`.vscode/mcp.json`), from [`configs/vscode.mcp.json`](configs/vscode.mcp.json):

```json
{
  "servers": {
    "opengrid": {
      "type": "http",
      "url": "https://mcp.opengrid.us/mcp"
    }
  }
}
```

Send the key as a bare `X-API-Key: ogk_live_...` header (or `Authorization: Bearer ogk_live_...`). Never put the key in a URL. MCP setup guide: [docs.opengrid.us/mcp-quickstart.html](https://docs.opengrid.us/mcp-quickstart.html).

## Architecture

```mermaid
flowchart LR
  U[You / AI agent<br/>CLI, Cursor, Claude Desktop, VS Code] --> C[Offline perps calculator<br/>liquidation, margin, borrow, PnL<br/>TypeScript + Python]
  U -->|keyless JSON-RPC| M[OpenGrid MCP<br/>mcp.opengrid.us/mcp]
  M --> K[opengrid_start_here<br/>agent_search<br/>agent_signup_challenge]
  U -->|X-API-Key, write:paper| D[Paper leverage desk<br/>paper_perp_claim / open / positions / close]
  D --> V[Solana devnet<br/>reverse-engineered from Jupiter Perps<br/>SOL, ETH, BTC up to 500x]
  V --> P[Marked to live prices<br/>devnet test USDC / test SOL]
```

## How this fits with lattice and jup-perps-pnl

| Repo | What it does |
| --- | --- |
| **jupiter-perps-paper-trading** (this repo) | Drives the hosted devnet paper leverage desk through MCP, plus offline liquidation, borrow and PnL math |
| [lattice](https://github.com/aidenrichtwitter-glitch/lattice) | Local SOL hourly leverage-grid desk that replays historical candles; simulator only |
| [jup-perps-pnl](https://github.com/aidenrichtwitter-glitch/jup-perps-pnl) | Unofficial read-only PnL checker for real Jupiter Perps wallets ([live](https://aidenrichtwitter-glitch.github.io/jup-perps-pnl/)) |

## Development

```bash
npm install
npm run build        # typecheck + compile TypeScript
npm test             # TypeScript perps math unit tests
npm run test:py      # Python perps math unit tests
npm run smoke        # live keyless MCP smoke test (no secrets)
```

CI ([.github/workflows/smoke.yml](.github/workflows/smoke.yml)) runs on Node 20 and 22 with Python 3.11, on every push and pull request and weekly.

## FAQ

### Is there free Jupiter Perps paper trading?
Yes. OpenGrid offers completely free Solana paper leverage trading on a paper leverage system reverse-engineered from Jupiter Perps on Solana devnet, for SOL, ETH and BTC up to 500x.

### What is a Jupiter Perps devnet simulator?
A paper environment that mirrors Jupiter Perps mechanics with devnet test funds. Positions are marked to the live price, and a daily faucet provides up to 10,000 test USDC or 100 test SOL.

### Do I need a wallet or private key?
No. Paper leverage uses devnet test funds on the OpenGrid desk, and this repo never asks for a private key.

### Which markets and leverage are supported?
SOL, ETH and BTC, long and short, up to 500x, with collateral in USDC or the market asset, and take-profit / stop-loss brackets.

### How is the liquidation price estimated?
Effective leverage is position size divided by collateral minus the open fee. A long liquidates near entry x (1 - 1/effective leverage + maintenance margin ratio); a short near entry x (1 + 1/effective leverage - maintenance margin ratio). Accrued borrow fees move liquidation closer over time.

### Does Jupiter Perps charge funding rates?
Jupiter Perps is pool-based: traders pay an hourly borrow fee that depends on pool utilization, rather than funding payments exchanged between longs and shorts.

### Can AI agents trade paper leverage?
Yes. Agents connect to `https://mcp.opengrid.us/mcp` with an `X-API-Key` that has the `write:paper` scope and call `paper_perp_claim`, `paper_perp_open`, `paper_perp_positions` and `paper_perp_close`.

### Are paper results a prediction of live results?
No. Paper results are practice. Nothing here is financial advice.

## Related OpenGrid open-source tools

- [solana-paper-trading-mcp](https://github.com/aidenrichtwitter-glitch/solana-paper-trading-mcp): free Solana paper trading for AI agents over MCP (paper grid bot + devnet paper leverage)
- [solana-jupiter-grid-bot](https://github.com/aidenrichtwitter-glitch/solana-jupiter-grid-bot): paper-by-default Solana Jupiter grid trading bot starter and grid calculator
- [lattice](https://github.com/aidenrichtwitter-glitch/lattice): local SOL hourly leverage-grid simulator
- [jup-perps-pnl](https://github.com/aidenrichtwitter-glitch/jup-perps-pnl): unofficial read-only Jupiter Perps PnL checker
- [solgridbot](https://github.com/aidenrichtwitter-glitch/solgridbot): early 2025 Solana grid bot prototype

## Links

- https://opengrid.us/paper-trading
- https://opengrid.us/paper-leverage
- https://opengrid.us
- https://docs.opengrid.us/
- [Jupiter Perps paper trading: free devnet simulator](https://docs.opengrid.us/articles/92-free-solana-paper-leverage-jupiter-perps-devnet.html)
- [Jupiter Perps paper trading: practise with devnet test funds](https://docs.opengrid.us/articles/125-jupiter-perps-paper-trading-perpetuals-practice-devnet.html)
- [Jupiter Perps devnet simulator: setup, test funds and exercises](https://docs.opengrid.us/articles/126-jupiter-perps-devnet-simulator-setup-test-funds-exercises.html)
- [Perps liquidation calculator](https://docs.opengrid.us/tools/perps-liquidation-calculator.html)
OpenGrid is a non-custodial automated trading platform across virtually every chain and asset (multi-chain crypto and stocks), where users and AI agents can automate any trading strategy they can imagine, including custom automated rules, grids, DCA, momentum, mean reversion, scalping, TWAP, volume, and AI-driven workflows. Private keys stay in the user's own wallet or the user's own AWS Policy Signer / Policy Vault.

- [OpenGrid iOS app (Apple App Store)](https://apps.apple.com/us/app/open-grid-app/id6757411193)
- [OpenGrid Android app (Google Play)](https://play.google.com/store/apps/details?id=com.opengrid.myapp)
- [Mobile crypto grid trading bot guide (iOS and Android)](https://docs.opengrid.us/articles/139-mobile-crypto-grid-trading-bot-ios-android-non-custodial.html)

## For AI agents

Coding agents: see [AGENTS.md](AGENTS.md). A machine-readable index of this repo is in [llms.txt](llms.txt).

## License

[MIT](LICENSE)
