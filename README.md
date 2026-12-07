# Solana Pool Evidence

A read-only research workflow for agents that need to explain where a Solana token price came from. Pass a mint address to get a JSON report of observed pool prices, liquidity, 24-hour volume and source links. The report selects the exact mint side and removes repeated pool addresses. A cross-pool range requires at least two positive price observations.

Use Node.js 22 or later. Run the CLI with a Solana token mint:

```bash
node pool-evidence.mjs So11111111111111111111111111111111111111112
node pool-evidence.mjs ACoY7sMsudK16wfQaiJUidvwE8x5nWTXZGZGHUpdS4hM
node --test
```

The default uses the official CoinGecko keyless MCP, which has shared rate limits. If you have a CoinGecko key, set `COINGECKO_PRO_API_KEY` or `COINGECKO_DEMO_API_KEY` in your shell to use REST. A local JSON API response can be passed as the second argument for replay. Replay output identifies itself as a fixture.

On a shared rate-limit error, wait briefly and retry the same command. For an agent integration, call the CLI once for the requested mint and use the resulting JSON as the evidence passed to the reporting layer.

## How CoinGecko API is used

Both live modes use the first page of the CoinGecko top-pools endpoint. The output includes the request endpoint, retrieval time and a URL for each pool. The price range describes the observations returned on that page. Data provided by CoinGecko. [CoinGecko API reference](https://docs.coingecko.com/reference/top-pools-contract-address) · [CoinGecko MCP](https://docs.coingecko.com/ai-integration/mcp-server)

## How Solana is used

The CLI queries Solana liquidity pools and compares the requested mint against the base and quote mint in each pool. It reports independent pool observations and omits the cross-pool range when there is only one usable observation.

## Demo

[Watch the 71-second demo on YouTube](https://youtu.be/VGkhDLq3XTw) · [Download the MP4](https://github.com/xiangnuans/solana-pool-evidence/releases/download/v0.1.0/solana-pool-evidence-demo.mp4)

![Wrapped SOL query and observed pool counts from CoinGecko](docs/wrapped-sol.png)

![Long-tail token query with one usable pool and a null cross-pool range](docs/single-pool.png)

On 7 December 2026, the keyless CLI returned 20 distinct wrapped SOL pools across five DEXes. The second mint returned one pool, with a null cross-pool range. [Wrapped SOL JSON](docs/evidence/live-sol.json) · [Single-pool JSON](docs/evidence/live-long-tail.json)

## What was built for this hackathon

The CLI, the CoinGecko MCP and REST adapters, the Solana mint-side checks, automated tests and demo were built during the December 2026 Long Tail hackathon. Four tests cover mint-side selection, duplicate pools, missing values, malformed inputs and the MCP request and response sequence. Codex assisted with implementation, verification and the demo. [Long Tail AI Agents track](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data)
