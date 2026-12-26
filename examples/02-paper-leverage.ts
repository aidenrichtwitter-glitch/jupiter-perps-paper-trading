/**
 * 02 - Devnet paper leverage: faucet claim -> open -> monitor -> close. Test funds only.
 *
 * Uses the MCP tools paper_perp_positions, paper_perp_claim, paper_perp_open and paper_perp_close
 * on OpenGrid's free Solana paper leverage desk (reverse-engineered from Jupiter Perps on Solana devnet).
 *
 * Defaults are deliberately modest: claim 100 test USDC, open a SOL long with 100 USD collateral at 5x,
 * with take-profit and stop-loss brackets, then close it. Override with flags:
 *   --market SOL|ETH|BTC  --side long|short  --collateral N  --leverage N  --claim N  --keep
 *
 * Needs OPENGRID_API_KEY (scope write:paper). Without it the script runs keyless discovery,
 * explains how to get a key, and exits 0.
 */
import { OpenGridMcpClient, toolOutcome, hasApiKey, KEY_HELP } from "../src/opengrid-mcp-client.js";
import { computePerps } from "../src/perps-calculator.js";

declare const process: { argv: string[]; exitCode?: number };

function flag(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function summary(json: any): string {
  if (!json || typeof json !== "object") return "";
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(json)) {
    if (v === null || ["string", "number", "boolean"].includes(typeof v)) out[k] = v;
  }
  return JSON.stringify(out).slice(0, 500);
}

function findPosition(json: any, market: string, side: string): any {
  const list: any[] = json?.positions ?? json?.openPositions ?? [];
  return list.find((p) => String(p.symbol ?? p.market ?? "").toUpperCase() === market && String(p.side ?? "").toLowerCase() === side) ?? list[0];
}

async function main() {
  const market = flag("--market", "SOL").toUpperCase() as "SOL" | "ETH" | "BTC";
  const side = flag("--side", "long").toLowerCase() as "long" | "short";
  const collateralUsd = Number(flag("--collateral", "100"));
  const leverage = Number(flag("--leverage", "5"));
  const claim = Number(flag("--claim", "100"));
  const keep = process.argv.includes("--keep");

  const mcp = new OpenGridMcpClient();
  await mcp.initialize();
  const start = toolOutcome(await mcp.callTool("opengrid_start_here"));
  console.log(`Keyless check: opengrid_start_here -> ${start.isError ? "ERROR" : "ok"}`);

  if (!hasApiKey()) {
    console.log("\n" + KEY_HELP);
    return;
  }

  // 1. Desk state and live mark price.
  const before = await mcp.callToolRetry("paper_perp_positions");
  if (before.isError) throw new Error("paper_perp_positions failed: " + before.text.slice(0, 300));
  const mark = Number(before.json?.prices?.[market]);
  console.log(`Desk before: USDC ${before.json?.usdcBalance}, SOL ${before.json?.solBalance}, open positions ${(before.json?.positions || []).length}, ${market} mark ${mark}`);
  console.log(`Faucet allowance remaining: ${JSON.stringify(before.json?.allowance ?? {})}`);

  // Offline estimate at the live mark, using illustrative fee inputs (compare with the desk's own quote).
  if (mark > 0) {
    const est = computePerps({ market, side, entry: mark, collateralUsd, leverage });
    console.log(`Offline estimate (${leverage}x ${side}): liquidation ~${est.liquidationPrice.toFixed(4)}, distance ${est.liquidationDistancePct.toFixed(3)}%, effective leverage ${est.effectiveLeverage.toFixed(2)}x`);
  }

  // 2. Daily devnet faucet: test USDC.
  const claimed = await mcp.callToolRetry("paper_perp_claim", { asset: "USDC", amount: claim });
  console.log(`paper_perp_claim ${claim} test USDC -> ${claimed.isError ? "ERROR: " : "ok "}${claimed.isError ? claimed.text.slice(0, 300) : summary(claimed.json)}`);

  // 3. Open a paper leveraged position with TP/SL brackets ~3% away.
  const tp = mark > 0 ? Number((side === "long" ? mark * 1.03 : mark * 0.97).toFixed(4)) : undefined;
  const sl = mark > 0 ? Number((side === "long" ? mark * 0.97 : mark * 1.03).toFixed(4)) : undefined;
  const openArgs: Record<string, unknown> = { symbol: market, side, collateral: "USDC", collateralUsd, leverage };
  if (tp !== undefined) openArgs.takeProfitPrice = tp;
  if (sl !== undefined) openArgs.stopLossPrice = sl;
  const opened = await mcp.callToolRetry("paper_perp_open", openArgs);
  console.log(`paper_perp_open ${market} ${side} ${collateralUsd} USD @ ${leverage}x (TP ${tp}, SL ${sl}) -> ${opened.isError ? "ERROR: " : "ok "}${opened.isError ? opened.text.slice(0, 400) : summary(opened.json)}`);
  if (opened.isError) {
    process.exitCode = 1;
    return;
  }

  // 4. Monitor.
  const during = await mcp.callToolRetry("paper_perp_positions");
  const pos = findPosition(during.json, market, side);
  if (pos) {
    const view: Record<string, unknown> = {};
    for (const k of ["id", "positionId", "symbol", "market", "side", "leverage", "collateralUsd", "sizeUsd", "entryPrice", "markPrice", "liquidationPrice", "unrealizedPnlUsd", "takeProfitPrice", "stopLossPrice"]) {
      if (pos[k] !== undefined) view[k] = pos[k];
    }
    console.log("Open position:", JSON.stringify(view));
  } else {
    console.log("paper_perp_positions ->", during.text.slice(0, 600));
  }

  // 5. Close unless --keep.
  if (!keep) {
    let closed = await mcp.callToolRetry("paper_perp_close", { symbol: market, side });
    let after = await mcp.callToolRetry("paper_perp_positions");
    const stillOpen = () => ((after.json?.positions || []) as any[]).some((p) => String(p.symbol ?? p.market ?? "").toUpperCase() === market && String(p.side ?? "").toLowerCase() === side);
    // Devnet confirmation can lag behind the close response; poll the desk before deciding.
    for (let i = 0; i < 5 && stillOpen(); i++) {
      await new Promise((r) => setTimeout(r, 6000));
      after = await mcp.callToolRetry("paper_perp_positions");
    }
    if (stillOpen()) {
      console.log("  close did not land, retrying once");
      closed = await mcp.callToolRetry("paper_perp_close", { symbol: market, side });
      after = await mcp.callToolRetry("paper_perp_positions");
    }
    if (closed.isError && !stillOpen()) {
      console.log(`paper_perp_close ${market} ${side} -> confirmed closed on the desk (the close response reported: ${closed.text.slice(0, 120)})`);
    } else {
      console.log(`paper_perp_close ${market} ${side} -> ${closed.isError ? "ERROR: " : "ok "}${closed.isError ? closed.text.slice(0, 300) : summary(closed.json)}`);
    }
    if (stillOpen()) {
      console.log("  position still open after close attempts");
      process.exitCode = 1;
    }
    console.log(`Desk after: USDC ${after.json?.usdcBalance}, open positions ${(after.json?.positions || []).length}`);
  } else {
    console.log("--keep set: paper position left open");
  }
  console.log("All funds above are devnet test funds. Paper results are practice, not a prediction of live results.");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
