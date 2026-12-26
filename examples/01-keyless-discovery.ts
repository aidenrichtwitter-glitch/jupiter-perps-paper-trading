/**
 * 01 - Keyless discovery. No API key, no wallet, no private key.
 */
import { OpenGridMcpClient, toolOutcome } from "../src/opengrid-mcp-client.js";

declare const process: { exitCode?: number };

async function main() {
  const c = new OpenGridMcpClient();
  console.log(`Endpoint: ${c.url} (key: ${c.apiKey ? "set" : "none"})`);
  const init = await c.initialize();
  console.log("initialize ->", JSON.stringify(init.result?.serverInfo));
  const tools: any[] = (await c.listTools()).result?.tools || [];
  console.log(`tools/list -> ${tools.length} tools (live count)`);
  for (const n of ["paper_perp_claim", "paper_perp_open", "paper_perp_positions", "paper_perp_close"]) {
    console.log(`  ${tools.some((t) => t.name === n) ? "found" : "MISSING"} ${n}`);
  }
  const start = toolOutcome(await c.callTool("opengrid_start_here"));
  console.log(`opengrid_start_here -> ${start.isError ? "ERROR" : "ok"}: ${start.json?.startHere?.headline ?? start.text.slice(0, 120)}`);
  const search = toolOutcome(await c.callTool("agent_search", { q: "jupiter perps paper trading" }));
  console.log(`agent_search "jupiter perps paper trading" -> ${search.isError ? "ERROR" : "ok"} (${search.text.length} chars)`);
  if (!c.apiKey) {
    const pos = toolOutcome(await c.callTool("paper_perp_positions"));
    console.log(`paper_perp_positions without key -> ${pos.isError ? "key required (expected): " + pos.text.slice(0, 80) : "unexpected success"}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
