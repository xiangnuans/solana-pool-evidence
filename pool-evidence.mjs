import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { fetchPoolsWithMcp, mcpEndpoint } from "./coingecko-mcp.mjs";

const base58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/u;

function metric(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const number = Number(value);
  return Number.isFinite(number) && String(value).trim() !== "" && number >= 0
    ? number
    : null;
}

export function summarizePools(mint, rows, source) {
  if (!base58.test(mint)) throw new Error("Expected a Solana token mint address");
  if (!Array.isArray(rows)) throw new Error("CoinGecko response has no pool array");

  const poolsByAddress = new Map();
  for (const row of rows) {
    const fields = row?.attributes;
    const id = "solana_" + mint;
    const base = row?.relationships?.base_token?.data?.id === id;
    const quote = row?.relationships?.quote_token?.data?.id === id;
    if (!fields || !base58.test(fields.address ?? "") || (!base && !quote)) continue;
    if (poolsByAddress.has(fields.address)) continue;
    poolsByAddress.set(fields.address, {
      address: fields.address,
      name: fields.name ?? null,
      dex: row.relationships?.dex?.data?.id ?? null,
      priceUsd: metric(base ? fields.base_token_price_usd : fields.quote_token_price_usd),
      reserveUsd: metric(fields.reserve_in_usd),
      volume24hUsd: metric(fields.volume_usd?.h24),
      evidenceUrl: "https://www.geckoterminal.com/solana/pools/" + fields.address,
    });
  }

  const pools = [...poolsByAddress.values()].sort(
    (left, right) => (right.reserveUsd ?? -1) - (left.reserveUsd ?? -1),
  );
  const prices = pools.flatMap(({ priceUsd }) => priceUsd > 0 ? [priceUsd] : []);
  const venues = new Set(pools.flatMap(({ dex }) => dex ? [dex] : []));
  const priceRange = prices.length >= 2
    ? { minUsd: Math.min(...prices), maxUsd: Math.max(...prices) }
    : null;
  const pricesDisagree = priceRange ? priceRange.minUsd !== priceRange.maxUsd : null;

  return {
    mint,
    network: "solana",
    source,
    rowsReceived: rows.length,
    distinctPools: pools.length,
    dexesObserved: venues.size,
    positivePriceObservations: prices.length,
    priceRange,
    pricesDisagree,
    pools,
  };
}

async function main([mint, fixture]) {
  if (!base58.test(mint ?? "")) {
    throw new Error("Usage: node pool-evidence.mjs <Solana mint> [fixture.json]");
  }
  if (fixture) {
    const payload = JSON.parse(await readFile(fixture, "utf8"));
    return summarizePools(mint, payload.data, { mode: "fixture" });
  }

  const proKey = process.env.COINGECKO_PRO_API_KEY;
  const demoKey = process.env.COINGECKO_DEMO_API_KEY;
  if (!proKey && !demoKey) {
    const payload = await fetchPoolsWithMcp(mint);
    return summarizePools(mint, payload?.data, {
      mode: "live",
      provider: "CoinGecko MCP",
      endpoint: mcpEndpoint,
      fetchedAt: new Date().toISOString(),
    });
  }
  const endpoint = new URL(
    "/api/v3/onchain/networks/solana/tokens/" + mint + "/pools?page=1",
    proKey ? "https://pro-api.coingecko.com" : "https://api.coingecko.com",
  );
  const response = await fetch(endpoint, {
    headers: { [proKey ? "x-cg-pro-api-key" : "x-cg-demo-api-key"]: proKey || demoKey },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("CoinGecko returned HTTP " + response.status);
  const payload = await response.json();
  return summarizePools(mint, payload.data, {
    mode: "live",
    endpoint: endpoint.href,
    fetchedAt: new Date().toISOString(),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2))
    .then((report) => process.stdout.write(JSON.stringify(report, null, 2) + "\n"))
    .catch((error) => {
      process.stderr.write(error.message + "\n");
      process.exitCode = 1;
    });
}
