import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizePools } from "./pool-evidence.mjs";
import { fetchPoolsWithMcp } from "./coingecko-mcp.mjs";

const mint = "So11111111111111111111111111111111111111112";
const target = "solana_" + mint;
const stablecoin = "solana_EPjFWdd5AufqSSqeM2q8FowNGQvHjCETnRLYk6wDtmDv";
const makePool = (address, base, quote, prices, dex) => ({
  attributes: { address, ...prices },
  relationships: {
    base_token: { data: { id: base } },
    quote_token: { data: { id: quote } },
    dex: { data: { id: dex } },
  },
});
const poolA = makePool("11111111111111111111111111111111", target, stablecoin,
  { base_token_price_usd: "10", quote_token_price_usd: "1", reserve_in_usd: "30" }, "test-a");
const poolB = makePool("22222222222222222222222222222222", stablecoin, target,
  { base_token_price_usd: "1", quote_token_price_usd: "12", reserve_in_usd: "40" }, "test-b");

test("uses the requested mint side, skips unrelated pools and deduplicates addresses", () => {
  const unrelated = makePool("33333333333333333333333333333333", stablecoin, "solana_other",
    { base_token_price_usd: "100" }, "unrelated");
  const report = summarizePools(mint, [poolA, poolB, unrelated, poolA], { mode: "fixture" });
  assert.deepEqual(report.priceRange, { minUsd: 10, maxUsd: 12 });
  assert.equal(report.distinctPools, 2);
  assert.equal(report.dexesObserved, 2);
  assert.equal(report.pricesDisagree, true);
  assert.equal(report.pools[0].dex, "test-b");
});

test("keeps unavailable metrics distinct from zero and avoids a one-pool comparison", () => {
  const incomplete = makePool("22222222222222222222222222222222", target, stablecoin,
    { base_token_price_usd: null, reserve_in_usd: "0", volume_usd: { h24: "" } }, "test-a");
  const report = summarizePools(mint, [poolA, incomplete], { mode: "fixture" });
  assert.equal(report.pools[1].reserveUsd, 0);
  assert.equal(report.pools[1].volume24hUsd, null);
  assert.equal(report.priceRange, null);
  assert.equal(report.pricesDisagree, null);
});

test("rejects a malformed mint or a response without a pool array", () => {
  assert.throws(() => summarizePools("not-a-mint", [], {}), /mint address/u);
  assert.throws(() => summarizePools(mint, undefined, {}), /pool array/u);
});

test("uses the negotiated MCP session and unwraps the execute tool's SSE response", async () => {
  const methods = [];
  const payload = { data: [poolA] };
  const request = async (_endpoint, init) => {
    if (init.method === "DELETE") {
      methods.push("DELETE");
      assert.equal(init.headers["Mcp-Session-Id"], "test-session");
      return new Response(null, { status: 204 });
    }
    const { id, method, params } = JSON.parse(init.body);
    methods.push(method);
    if (method === "initialize") {
      return Response.json({ id, result: { protocolVersion: "2025-03-26" } }, {
        headers: { "mcp-session-id": "test-session" },
      });
    }
    assert.equal(init.headers["Mcp-Session-Id"], "test-session");
    if (method === "notifications/initialized") return new Response(null, { status: 202 });
    assert.equal(method, "tools/call");
    assert.equal(params.name, "execute");
    assert.ok(params.arguments.code.includes(mint));
    const result = { content: [{ type: "text", text: JSON.stringify({ result: payload }) }] };
    return new Response(`event: message\r\ndata: ${JSON.stringify({ id, result })}\r\n\r\n`, {
      headers: { "content-type": "text/event-stream" },
    });
  };
  assert.deepEqual(await fetchPoolsWithMcp(mint, request), payload);
  assert.deepEqual(methods, ["initialize", "notifications/initialized", "tools/call", "DELETE"]);
});
