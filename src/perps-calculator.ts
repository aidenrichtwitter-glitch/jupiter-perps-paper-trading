/**
 * Jupiter Perps Liquidation, Margin, Borrow-Rate & PnL Calculator (offline, zero dependencies).
 *
 * Formulas follow the OpenGrid docs:
 * https://docs.opengrid.us/articles/108-jupiter-perps-funding-borrow-fees-liquidation-devnet-paper-testing.html
 * https://docs.opengrid.us/tools/grid-and-perps-formula-cheat-sheet.html
 *
 *   position size       = collateral x leverage
 *   open fee            = position size x open fee rate
 *   effective leverage  = position size / (collateral - open fee)
 *   Long  liquidation   = entry x (1 - 1/effective leverage + maintenance margin ratio)
 *   Short liquidation   = entry x (1 + 1/effective leverage - maintenance margin ratio)
 *   borrow cost         = position size x hourly borrow rate x hours held
 *   net PnL             = price PnL - open fee - close fee - accrued borrow - price impact
 *
 * Educational estimates on your inputs. The quote preview on the paper leverage desk is the
 * reference for a specific position. Not a backtest, forecast or performance claim.
 */

export type Side = "long" | "short";
export type Market = "SOL" | "ETH" | "BTC";

export interface PerpsInputs {
  market: Market;
  side: Side;
  entry: number;
  collateralUsd: number;
  leverage: number;
  /** Open/close fee on position size, percent. Illustrative default; use the fee in your quote. */
  feePct: number;
  /** Maintenance margin ratio as a fraction of position size (0.002 = 0.2%). Illustrative default. */
  maintenanceMarginRatio: number;
  /** Hourly borrow rate on position size, percent per hour. Illustrative default. */
  hourlyBorrowRatePct: number;
  hoursHeld: number;
  /** Optional exit price for PnL. */
  exit?: number;
  /** Optional price impact cost in USD. */
  priceImpactUsd: number;
  takeProfitPrice?: number;
  stopLossPrice?: number;
}

export const MARKETS: Market[] = ["SOL", "ETH", "BTC"];
export const MAX_LEVERAGE = 500;

export const DEFAULTS: PerpsInputs = {
  market: "SOL",
  side: "long",
  entry: 150,
  collateralUsd: 1000,
  leverage: 10,
  feePct: 0.06,
  maintenanceMarginRatio: 0.002,
  hourlyBorrowRatePct: 0.001,
  hoursHeld: 24,
  priceImpactUsd: 0,
};

export interface PerpsResult {
  inputs: PerpsInputs;
  positionSizeUsd: number;
  quantity: number;
  openFeeUsd: number;
  closeFeeUsd: number;
  effectiveLeverage: number;
  liquidationPrice: number;
  liquidationDistancePct: number;
  /** True when the formula puts liquidation at or beyond entry, i.e. the position is underwater at open. */
  liquidatableAtOpen: boolean;
  borrowPerHourUsd: number;
  borrowUsd: number;
  borrowPctOfCollateral: number;
  liquidationPriceAfterBorrow: number;
  liquidationDistanceAfterBorrowPct: number;
  /** Hours of borrow alone that would bring liquidation to the entry price (null if never). */
  borrowOnlyLiquidationHours: number | null;
  pnl?: {
    exit: number;
    pricePnlUsd: number;
    netPnlUsd: number;
    netPnlPctOfCollateral: number;
    roePct: number;
  };
  takeProfit?: { price: number; netPnlUsd: number };
  stopLoss?: { price: number; netPnlUsd: number };
  riskReward?: number;
}

function liqPrice(side: Side, entry: number, size: number, backing: number, mmr: number): number {
  const effLev = size / backing;
  return side === "long" ? entry * (1 - 1 / effLev + mmr) : entry * (1 + 1 / effLev - mmr);
}

function distancePct(side: Side, entry: number, liq: number): number {
  // Positive when liquidation is on the losing side of entry.
  return side === "long" ? ((entry - liq) / entry) * 100 : ((liq - entry) / entry) * 100;
}

export function netPnlAt(inp: PerpsInputs, exit: number, borrowUsd: number, openFee: number, size: number): { pricePnlUsd: number; netPnlUsd: number } {
  const pricePnlUsd = inp.side === "long" ? (size * (exit - inp.entry)) / inp.entry : (size * (inp.entry - exit)) / inp.entry;
  const closeFee = (size * inp.feePct) / 100;
  return { pricePnlUsd, netPnlUsd: pricePnlUsd - openFee - closeFee - borrowUsd - inp.priceImpactUsd };
}

export function computePerps(partial: Partial<PerpsInputs> = {}): PerpsResult {
  const inp: PerpsInputs = { ...DEFAULTS, ...partial };
  if (!MARKETS.includes(inp.market)) throw new Error("market must be SOL, ETH or BTC");
  if (inp.side !== "long" && inp.side !== "short") throw new Error("side must be long or short");
  if (!(inp.entry > 0)) throw new Error("entry must be > 0");
  if (!(inp.collateralUsd > 0)) throw new Error("collateralUsd must be > 0");
  if (!(inp.leverage >= 1 && inp.leverage <= MAX_LEVERAGE)) throw new Error(`leverage must be between 1 and ${MAX_LEVERAGE}`);
  for (const k of ["feePct", "maintenanceMarginRatio", "hourlyBorrowRatePct", "hoursHeld", "priceImpactUsd"] as const) {
    if (!(inp[k] >= 0)) throw new Error(k + " must be >= 0");
  }

  const size = inp.collateralUsd * inp.leverage;
  const openFee = (size * inp.feePct) / 100;
  const backing0 = inp.collateralUsd - openFee;
  if (!(backing0 > 0)) throw new Error("open fee consumes all collateral");
  const effLev = size / backing0;
  const liq = liqPrice(inp.side, inp.entry, size, backing0, inp.maintenanceMarginRatio);
  const dist = distancePct(inp.side, inp.entry, liq);

  const hourly = inp.hourlyBorrowRatePct / 100;
  const borrowPerHour = size * hourly;
  const borrow = borrowPerHour * inp.hoursHeld;
  const backingT = backing0 - borrow;
  let liqT: number;
  let distT: number;
  if (backingT > 0) {
    liqT = liqPrice(inp.side, inp.entry, size, backingT, inp.maintenanceMarginRatio);
    distT = distancePct(inp.side, inp.entry, liqT);
  } else {
    liqT = inp.entry;
    distT = 0;
  }

  // Borrow-only liquidation: backing shrinks until 1/effLev == mmr + initial margin fraction... solve
  // long: entry*(1 - backing/size + mmr) = entry -> backing/size = mmr -> backing = size*mmr
  const backingAtLiq = size * inp.maintenanceMarginRatio;
  const borrowOnlyHours = borrowPerHour > 0 && backing0 > backingAtLiq ? (backing0 - backingAtLiq) / borrowPerHour : backing0 <= backingAtLiq ? 0 : null;

  const res: PerpsResult = {
    inputs: inp,
    positionSizeUsd: size,
    quantity: size / inp.entry,
    openFeeUsd: openFee,
    closeFeeUsd: openFee,
    effectiveLeverage: effLev,
    liquidationPrice: liq,
    liquidationDistancePct: dist,
    liquidatableAtOpen: dist <= 0,
    borrowPerHourUsd: borrowPerHour,
    borrowUsd: borrow,
    borrowPctOfCollateral: (borrow / inp.collateralUsd) * 100,
    liquidationPriceAfterBorrow: liqT,
    liquidationDistanceAfterBorrowPct: distT,
    borrowOnlyLiquidationHours: borrowOnlyHours,
  };

  if (inp.exit !== undefined) {
    if (!(inp.exit > 0)) throw new Error("exit must be > 0");
    const p = netPnlAt(inp, inp.exit, borrow, openFee, size);
    res.pnl = {
      exit: inp.exit,
      pricePnlUsd: p.pricePnlUsd,
      netPnlUsd: p.netPnlUsd,
      netPnlPctOfCollateral: (p.netPnlUsd / inp.collateralUsd) * 100,
      roePct: (p.netPnlUsd / inp.collateralUsd) * 100,
    };
  }
  if (inp.takeProfitPrice !== undefined) {
    res.takeProfit = { price: inp.takeProfitPrice, netPnlUsd: netPnlAt(inp, inp.takeProfitPrice, borrow, openFee, size).netPnlUsd };
  }
  if (inp.stopLossPrice !== undefined) {
    res.stopLoss = { price: inp.stopLossPrice, netPnlUsd: netPnlAt(inp, inp.stopLossPrice, borrow, openFee, size).netPnlUsd };
  }
  if (res.takeProfit && res.stopLoss && res.stopLoss.netPnlUsd < 0) {
    res.riskReward = res.takeProfit.netPnlUsd / Math.abs(res.stopLoss.netPnlUsd);
  }
  return res;
}

export interface LadderRow {
  leverage: number;
  effectiveLeverage: number;
  longLiquidation: number;
  shortLiquidation: number;
  distancePct: number;
  liquidatableAtOpen: boolean;
  borrowPerHourUsd: number;
}

export function leverageLadder(leverages: number[], base: Partial<PerpsInputs> = {}): LadderRow[] {
  return leverages.map((lev) => {
    const l = computePerps({ ...base, leverage: lev, side: "long" });
    const s = computePerps({ ...base, leverage: lev, side: "short" });
    return {
      leverage: lev,
      effectiveLeverage: l.effectiveLeverage,
      longLiquidation: l.liquidationPrice,
      shortLiquidation: s.liquidationPrice,
      distancePct: l.liquidationDistancePct,
      liquidatableAtOpen: l.liquidatableAtOpen,
      borrowPerHourUsd: l.borrowPerHourUsd,
    };
  });
}

const f = (n: number, d = 2) => n.toFixed(d);

export function formatPerps(r: PerpsResult, ladder: LadderRow[]): string {
  const i = r.inputs;
  const L: string[] = [];
  L.push("Jupiter Perps Liquidation, Margin, Borrow-Rate & PnL Calculator (offline estimates)");
  L.push(`${i.market} ${i.side} | entry ${i.entry} | collateral ${i.collateralUsd} USD | leverage ${i.leverage}x`);
  L.push(`Position size: ${f(r.positionSizeUsd)} USD (${r.quantity.toFixed(6)} ${i.market})`);
  L.push(`Open fee: ${f(r.openFeeUsd, 4)} USD (${i.feePct}% of size) | effective leverage after fee: ${f(r.effectiveLeverage)}x`);
  L.push(`Liquidation price: ${f(r.liquidationPrice, 4)} | distance from entry: ${f(r.liquidationDistancePct, 4)}%${r.liquidatableAtOpen ? "  (at or past liquidation at open with these inputs)" : ""}`);
  L.push(`Borrow: ${f(r.borrowPerHourUsd, 4)} USD/hour -> ${f(r.borrowUsd, 4)} USD over ${i.hoursHeld} h (${f(r.borrowPctOfCollateral, 4)}% of collateral)`);
  L.push(`Liquidation after ${i.hoursHeld} h of borrow: ${f(r.liquidationPriceAfterBorrow, 4)} | distance ${f(r.liquidationDistanceAfterBorrowPct, 4)}%`);
  if (r.borrowOnlyLiquidationHours !== null) L.push(`Borrow alone would reach liquidation after ~${f(r.borrowOnlyLiquidationHours, 1)} h if price never moved`);
  if (r.pnl) L.push(`PnL at exit ${r.pnl.exit}: price PnL ${f(r.pnl.pricePnlUsd, 4)} | net PnL ${f(r.pnl.netPnlUsd, 4)} USD (${f(r.pnl.netPnlPctOfCollateral, 4)}% of collateral)`);
  if (r.takeProfit) L.push(`Take profit ${r.takeProfit.price}: net PnL ${f(r.takeProfit.netPnlUsd, 4)} USD`);
  if (r.stopLoss) L.push(`Stop loss ${r.stopLoss.price}: net PnL ${f(r.stopLoss.netPnlUsd, 4)} USD`);
  if (r.riskReward !== undefined) L.push(`Reward/risk: ${f(r.riskReward, 3)}`);
  L.push("");
  L.push(`Leverage ladder (${i.market}, entry ${i.entry}, collateral ${i.collateralUsd}, fee ${i.feePct}%, maintenance ${i.maintenanceMarginRatio})`);
  L.push("leverage  eff.lev   long liq    short liq   distance%   borrow/hour  note");
  for (const row of ladder) {
    L.push(
      `${(row.leverage + "x").padEnd(10)}${(f(row.effectiveLeverage) + "x").padEnd(10)}${f(row.longLiquidation, 4).padEnd(12)}${f(row.shortLiquidation, 4).padEnd(12)}${f(row.distancePct, 4).padEnd(12)}${f(row.borrowPerHourUsd, 4).padEnd(13)}${row.liquidatableAtOpen ? "at/past liquidation at open" : ""}`,
    );
  }
  return L.join("\n");
}

export function parseArgs(argv: string[]): { inputs: Partial<PerpsInputs>; json: boolean; help: boolean; ladder: number[] } {
  const inputs: Partial<PerpsInputs> = {};
  let json = false;
  let help = false;
  let ladder = [5, 20, 100, 500];
  const num: Record<string, keyof PerpsInputs> = {
    "--entry": "entry",
    "--collateral": "collateralUsd",
    "--leverage": "leverage",
    "--fee": "feePct",
    "--maintenance": "maintenanceMarginRatio",
    "--borrow-rate": "hourlyBorrowRatePct",
    "--hours": "hoursHeld",
    "--exit": "exit",
    "--price-impact": "priceImpactUsd",
    "--tp": "takeProfitPrice",
    "--sl": "stopLossPrice",
  };
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k];
    if (a === "--json") json = true;
    else if (a === "--help" || a === "-h") help = true;
    else if (a === "--market") {
      const v = String(argv[++k] || "").toUpperCase() as Market;
      if (!MARKETS.includes(v)) throw new Error("--market must be SOL, ETH or BTC");
      inputs.market = v;
    } else if (a === "--side") {
      const v = String(argv[++k] || "").toLowerCase();
      if (v !== "long" && v !== "short") throw new Error("--side must be long or short");
      inputs.side = v;
    } else if (a === "--ladder") {
      ladder = String(argv[++k] || "").split(",").map(Number);
      if (!ladder.length || ladder.some((x) => !Number.isFinite(x))) throw new Error("--ladder needs comma-separated numbers");
    } else if (a in num) {
      const v = Number(argv[++k]);
      if (!Number.isFinite(v)) throw new Error(a + " needs a number");
      (inputs as Record<string, unknown>)[num[a]] = v;
    } else throw new Error("Unknown argument: " + a);
  }
  return { inputs, json, help, ladder };
}

export const HELP = `Usage: perps calculator [options]

  --market SOL|ETH|BTC     market (default ${DEFAULTS.market})
  --side long|short        direction (default ${DEFAULTS.side})
  --entry N                entry price (default ${DEFAULTS.entry})
  --collateral N           collateral in USD (default ${DEFAULTS.collateralUsd})
  --leverage N             1..500 (default ${DEFAULTS.leverage})
  --fee PCT                open/close fee on position size, percent (default ${DEFAULTS.feePct}, illustrative)
  --maintenance R          maintenance margin ratio as a fraction (default ${DEFAULTS.maintenanceMarginRatio}, illustrative)
  --borrow-rate PCT        hourly borrow rate on position size, percent (default ${DEFAULTS.hourlyBorrowRatePct}, illustrative)
  --hours N                hours held, for borrow cost (default ${DEFAULTS.hoursHeld})
  --exit N                 exit price for PnL
  --price-impact N         price impact cost in USD (default 0)
  --tp N                   take-profit price
  --sl N                   stop-loss price
  --ladder 5,20,100,500    leverage rows to print
  --json                   print JSON instead of a table
`;
