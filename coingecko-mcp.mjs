export const mcpEndpoint = "https://mcp.api.coingecko.com/mcp";

const version = "2025-03-26";

function rpcResponse(body, contentType, id) {
  if (!contentType.includes("text/event-stream")) return JSON.parse(body);

  for (const event of body.split(/\r?\n\r?\n/u)) {
    const data = event.split(/\r?\n/u)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /u, ""))
      .join("\n");
    if (data) {
      const message = JSON.parse(data);
      if (message.id === id) return message;
    }
  }
  throw new Error("CoinGecko MCP returned no response to the request");
}

export async function fetchPoolsWithMcp(mint, request = fetch) {
  const headers = {
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
  };
  async function post(method, params, id) {
    const response = await request(mcpEndpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`CoinGecko MCP ${method} returned HTTP ${response.status}`);
    if (id === undefined) {
      await response.body?.cancel();
      return;
    }
    const contentType = response.headers.get("content-type") ?? "";
    const message = rpcResponse(await response.text(), contentType, id);
    if (message.id !== id || message.error || !message.result) {
      throw new Error(message.error?.message ?? "Invalid CoinGecko MCP response");
    }
    return { result: message.result, sessionId: response.headers.get("mcp-session-id") };
  }

  const init = await post("initialize", {
    protocolVersion: version,
    capabilities: {},
    clientInfo: { name: "solana-pool-evidence", version: "0.1.0" },
  }, 1);
  if (init.result.protocolVersion !== version) throw new Error("Unsupported CoinGecko MCP version");
  headers["MCP-Protocol-Version"] = version;
  if (init.sessionId) headers["Mcp-Session-Id"] = init.sessionId;
  try {
    await post("notifications/initialized");
    const { result } = await post("tools/call", {
      name: "execute",
      arguments: {
        intent: "Retrieve the first page of read-only Solana pool evidence for a token mint",
        code: `async function run(client) {
          const response = await client.onchain.networks.tokens.pools.get(
            ${JSON.stringify(mint)}, { network: "solana", page: 1 },
          );
          return { data: (response.data ?? []).map(({ attributes, relationships }) => ({
            attributes: {
              address: attributes.address, name: attributes.name,
              base_token_price_usd: attributes.base_token_price_usd,
              quote_token_price_usd: attributes.quote_token_price_usd,
              reserve_in_usd: attributes.reserve_in_usd,
              volume_usd: { h24: attributes.volume_usd?.h24 },
            },
            relationships: {
              base_token: relationships?.base_token,
              quote_token: relationships?.quote_token,
              dex: relationships?.dex,
            },
          })) };
        }`,
      },
    }, 2);
    const output = result.content?.find((item) => item.type === "text")?.text;
    if (result.isError) throw new Error(`CoinGecko MCP query failed: ${output ?? "unknown error"}`);
    const payload = result.structuredContent ?? JSON.parse(output ?? "null");
    return payload?.result ?? payload;
  } finally {
    if (init.sessionId) {
      try {
        const response = await request(mcpEndpoint, {
          method: "DELETE",
          headers,
          signal: AbortSignal.timeout(3_000),
        });
        await response.body?.cancel();
      } catch {
        // A failed session close does not alter the observed pool data.
      }
    }
  }
}
