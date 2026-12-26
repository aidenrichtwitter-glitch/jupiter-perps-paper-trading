import test from "node:test";
import assert from "node:assert/strict";
import { computePerps, leverageLadder, parseArgs } from "../src/perps-calculator.js";
import { parseMcpBody } from "../src/opengrid-mcp-client.js";

const near = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test("10x long matches the docs worked example (entry 150, fee 0.06%, maintenance 0.002)", () => {
  const r = computePerps({ leverage: 10 });
  near(r.positionSizeUsd, 10000, 1e-9);
  near(r.openFeeUsd, 6, 1e-9);
  near(r.effectiveLeverage, 10.06, 0.005);
  near(r.liquidationPrice, 135.39);
  near(r.liquidationDistancePct, 9.74);
});

test("short liquidation is symmetric around entry", () => {
  const l = computePerps({ leverage: 10, side: "long" });
  const s = computePerps({ leverage: 10, side: "short" });
  near(s.liquidationPrice, 164.61);
  near(s.liquidationDistancePct, l.liquidationDistancePct);
});

test("5x / 20x / 100x / 500x ladder", () => {
  const rows = leverageLadder([5, 20, 100, 500]);
  near(rows[0].distancePct, 19.74);
  near(rows[1].distancePct, 4.74);
  near(rows[2].distancePct, 0.74);
  near(rows[3].effectiveLeverage, 714.29, 0.01);
  assert.equal(rows[3].liquidatableAtOpen, true);
  assert.equal(rows[0].liquidatableAtOpen, false);
});

test("borrow cost and borrow drag on liquidation", () => {
  const r = computePerps({ leverage: 10, hoursHeld: 24 });
  near(r.borrowPerHourUsd, 0.1, 1e-9);
  near(r.borrowUsd, 2.4, 1e-9);
  near(r.borrowPctOfCollateral, 0.24, 1e-9);
  assert.ok(r.liquidationPriceAfterBorrow > r.liquidationPrice, "borrow moves a long's liquidation closer to entry");
  const s = computePerps({ leverage: 10, hoursHeld: 24, side: "short" });
  assert.ok(s.liquidationPriceAfterBorrow < s.liquidationPrice, "borrow moves a short's liquidation closer to entry");
  const h100 = computePerps({ leverage: 100, hoursHeld: 24 * 7 });
  near(h100.borrowPctOfCollateral, 16.8, 1e-6);
});

test("net PnL matches the docs example: 200 - 6 - 6 - 2.40 = 185.60", () => {
  const r = computePerps({ leverage: 10, exit: 153, hoursHeld: 24 });
  near(r.pnl!.pricePnlUsd, 200, 1e-9);
  near(r.pnl!.netPnlUsd, 185.6, 1e-9);
});

test("short PnL profits when price falls", () => {
  const r = computePerps({ side: "short", leverage: 10, exit: 147, hoursHeld: 0 });
  near(r.pnl!.pricePnlUsd, 200, 1e-9);
  near(r.pnl!.netPnlUsd, 188, 1e-9);
});

test("TP/SL and reward/risk", () => {
  const r = computePerps({ leverage: 10, takeProfitPrice: 156, stopLossPrice: 147, hoursHeld: 24 });
  near(r.takeProfit!.netPnlUsd, 385.6, 1e-9);
  near(r.stopLoss!.netPnlUsd, -214.4, 1e-9);
  near(r.riskReward!, 385.6 / 214.4, 1e-9);
});

test("markets and leverage bounds", () => {
  for (const m of ["SOL", "ETH", "BTC"] as const) assert.equal(computePerps({ market: m }).inputs.market, m);
  assert.throws(() => computePerps({ leverage: 501 }));
  assert.throws(() => computePerps({ leverage: 0.5 }));
  assert.throws(() => computePerps({ market: "DOGE" as any }));
  assert.throws(() => computePerps({ entry: 0 }));
  const a = parseArgs(["--market", "btc", "--side", "short", "--ladder", "2,5"]);
  assert.equal(a.inputs.market, "BTC");
  assert.equal(a.inputs.side, "short");
  assert.deepEqual(a.ladder, [2, 5]);
});

test("MCP body parser handles JSON and SSE", () => {
  assert.equal(parseMcpBody('{"jsonrpc":"2.0","id":1,"result":{}}', "application/json").length, 1);
  const sse = parseMcpBody('event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"ok":true}}\n\n', "text/event-stream");
  assert.equal(sse[0].result.ok, true);
});
