# Market Data Broadcaster Worker

This is a standalone Cloudflare Worker that hosts the `MarketDataBroadcaster` Durable Object for real-time market data streaming.

## Why a Separate Worker?

Cloudflare Pages doesn't support internal Durable Objects. The solution is to deploy the Durable Object as a separate Worker and bind it to the Pages project as a service.

## Deployment

### First Time Setup

1. **Deploy the Worker** (from the project root):

   ```bash
   cd workers/market-data-broadcaster
   wrangler deploy
   cd ../..
   ```

2. **Deploy the Pages Project**:

   ```bash
   pnpm run build
   pnpm run deploy
   ```

### How It Works

1. The worker is deployed as `market-data-broadcaster`
2. The main Pages project binds to it via service binding in `wrangler.toml`
3. When your app calls `env.MARKET_DATA_BROADCASTER.fetch()`, it routes to this worker
4. The worker forwards requests to the Durable Object instance

## Local Development

**Important**: Durable Objects don't work in local development with Cloudflare Pages. You'll see warnings like:

```bash
warning: A DurableObjectNamespace in the config referenced the class "MarketDataBroadcaster"...
```

This is **expected and normal**. The Durable Object will work correctly in production after deployment.

### To Test Locally

You can test the worker independently:

```bash
cd workers/market-data-broadcaster
wrangler dev
```

Then make requests to `http://localhost:8787/stream`

## Files

- `src/index.ts` - Worker entry point that forwards requests to DO
- `src/MarketDataBroadcaster.ts` - Durable Object implementation
- `src/types/market-data.ts` - TypeScript types
- `wrangler.toml` - Worker configuration

## Durable Object Features

The `MarketDataBroadcaster` Durable Object provides:

- **SSE Streaming**: Real-time Server-Sent Events for market data
- **Connection Management**: Tracks connected clients
- **24h Volume Tracking**: Calculates rolling 24-hour volume
- **Market Metrics**: Stores latest market data for each token
- **Heartbeat**: Keeps connections alive and cleans up stale clients

## Troubleshooting

### Deployment Fails

Make sure you deploy the worker **before** deploying the Pages project.

### 500 Errors in Production

Check that the service binding name matches in both configs:

- Worker `wrangler.toml`: `name = "market-data-broadcaster"`
- Pages `wrangler.toml`: `service = "market-data-broadcaster"`

### SSE Connection Fails

Check Cloudflare Workers logs:

```bash
wrangler tail market-data-broadcaster
```
