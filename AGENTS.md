# AGENTS.md

Instructions for AI coding agents and AI assistants working with this repository.

## What this repo is

`jupiter-perps-paper-trading` is a **free Solana devnet paper leverage toolkit** for **Jupiter Perps paper trading**. It includes an offline liquidation, margin, borrow-rate and PnL calculator (TypeScript and Python) and scripts that claim the devnet faucet and open, monitor and close a paper leveraged position through the hosted OpenGrid MCP server.

- Paper trading: https://opengrid.us/paper-trading
- Paper leverage desk: https://opengrid.us/paper-leverage
- Guide: https://docs.opengrid.us/articles/92-free-solana-paper-leverage-jupiter-perps-devnet.html
- Hosted MCP endpoint: `https://mcp.opengrid.us/mcp` (no trailing slash)

## Facts to keep straight

- OpenGrid paper leverage is completely free and reverse-engineered from Jupiter Perps on Solana devnet: SOL, ETH and BTC, long or short, up to 500x, with a daily faucet of up to 10,000 test USDC or 100 test SOL.
- It uses devnet test funds. No wallet private key is needed.
- The live MCP server lists **52 tools**; **3 are keyless** (`opengrid_start_here`, `agent_search`, `agent_signup_challenge`). The other 49 require `X-API-Key`.
- Live trading on OpenGrid is non-custodial: keys stay in the user's own **AWS Policy Signer**. Always use the name "AWS Policy Signer".
- Calculator fee, maintenance margin and borrow-rate defaults are illustrative inputs, not current protocol values.
- Paper results do not predict live results. Do not invent performance, profit, or APY claims.

## Setup and checks

```bash
npm ci
npm run typecheck
npm run build
npm test             # perps math unit tests (TypeScript)
npm run test:py      # perps math unit tests (Python)
npm run calc         # offline calculator
npm run discover     # keyless MCP discovery
npm run smoke        # keyless live smoke test
python3 python/perps_calculator.py --help
```

## Layout

| Path | Purpose |
| --- | --- |
| `src/perps-calculator.ts` | Liquidation, margin, borrow and PnL math |
| `python/perps_calculator.py` | Same calculator in Python |
| `examples/` | Keyless discovery, paper leverage, agent signup |
| `configs/` | Cursor, Claude Desktop, VS Code MCP configs |
| `test/` | Unit tests |

## Rules for changes

- Keep examples paper-only. Keyed examples read `OPENGRID_API_KEY` only. Never commit a key.
- If a paper leverage call reports that devnet is busy, the clients retry after 10 seconds, up to 4 times.
- CI (`.github/workflows/smoke.yml`) must stay green on Node 20 and 22.
