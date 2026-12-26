/** Offline perps calculator CLI. Run: npm run calc -- --market SOL --leverage 20 --side short */
import { computePerps, formatPerps, leverageLadder, parseArgs, HELP } from "../src/perps-calculator.js";

declare const process: { argv: string[]; exitCode?: number; stdout: { write(s: string): void } };

try {
  const { inputs, json, help, ladder } = parseArgs(process.argv.slice(2));
  if (help) {
    process.stdout.write(HELP);
  } else {
    const res = computePerps(inputs);
    const rows = leverageLadder(ladder, {
      market: res.inputs.market,
      entry: res.inputs.entry,
      collateralUsd: res.inputs.collateralUsd,
      feePct: res.inputs.feePct,
      maintenanceMarginRatio: res.inputs.maintenanceMarginRatio,
      hourlyBorrowRatePct: res.inputs.hourlyBorrowRatePct,
    });
    console.log(json ? JSON.stringify({ position: res, ladder: rows }, null, 2) : formatPerps(res, rows));
  }
} catch (e: any) {
  console.error("Error:", e?.message ?? e);
  process.exitCode = 1;
}
