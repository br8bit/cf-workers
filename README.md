# Cloudflare Workers for Market Data Broadcasting and RPC Operations

This repository contains a collection of Cloudflare Workers that provide real-time market data broadcasting and isolated Solana RPC operations for a trading application. The architecture uses multiple specialized workers to handle different concerns while avoiding common Cloudflare Workers limitations.

## Architecture Overview

The repository is organized into multiple Cloudflare Workers, each serving a specific purpose:

1. **Market Data Broadcaster** - A Durable Object that provides real-time market data streaming via Server-Sent Events (SSE)
2. **RPC Service** - A standalone worker that isolates Solana blockchain operations to avoid RPC promise contamination issues

## Services

### Market Data Broadcaster

This worker hosts a Durable Object that enables real-time market data streaming using Server-Sent Events (SSE). It's designed to work with Cloudflare Pages by being deployed as a separate service that can be bound to the main application.

Key features:

- **Real-time Streaming**: Server-Sent Events (SSE) for live market data
- **Connection Management**: Tracks connected clients and manages subscriptions
- **Volume Tracking**: Calculates rolling 24-hour trading volumes
- **Market Metrics**: Maintains latest market data for various tokens
- **Heartbeat System**: Keeps connections alive and cleans up stale clients

The market data broadcaster is essential for applications requiring live market updates and real-time trading functionality.

### RPC Service

This worker addresses a specific Cloudflare limitation where `RpcPromise` objects from the `@solana/web3.js` library cannot be serialized when communicating with Durable Objects. The RPC service runs in a completely separate V8 isolate, making Solana blockchain calls and returning only plain JSON data.

Key features:

- **RPC Isolation**: Completely separate execution context for Solana calls
- **Clean Data Transfer**: Returns only plain JSON, avoiding serialization errors
- **Token Supply Queries**: Specialized endpoint for fetching token supply information
- **Health Checks**: Built-in monitoring endpoints

## Deployment

### Prerequisites

- [Node.js](https://nodejs.org/) 18+
- [pnpm](https://pnpm.io/)
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/)
- Cloudflare account with proper permissions

### Initial Setup

1. **Install dependencies**:

   ```bash
   cd workers/rpc-service
   pnpm install
   cd ../market-data-broadcaster
   pnpm install
   cd ..
   ```

2. **Deploy the RPC Service first**:

   ```bash
   cd workers/rpc-service
   wrangler deploy
   cd ../..
   ```

3. **Deploy the Market Data Broadcaster**:

   ```bash
   cd workers/market-data-broadcaster
   wrangler deploy
   cd ../..
   ```

### Configuration

After deploying the RPC Service, you'll need to configure the main application to use it:

1. Note the deployed RPC Service URL (e.g., `https://rpc-service.your-subdomain.workers.dev`)
2. Add the `RPC_WORKER_URL` environment variable to your main application:
   - Cloudflare Dashboard → Pages → Settings → Environment Variables
   - Add: `RPC_WORKER_URL` = `https://rpc-service.your-subdomain.workers.dev`
   - Apply to both Preview and Production environments

## Local Development

### Running Services Locally

Each service can be run independently for local development:

```bash
# Run the RPC service locally
cd workers/rpc-service
wrangler dev

# Run the market data broadcaster locally  
cd workers/market-data-broadcaster
wrangler dev
```

**Note**: Durable Objects do not work with Cloudflare Pages in local development. You will see warnings about this, which is expected behavior. The Durable Objects will function correctly in production.

### Testing Endpoints

**RPC Service Endpoints**:

- `POST /token-supply` - Fetch token supply information
- `GET /health` - Health check

**Market Data Broadcaster Endpoints**:

- `GET /stream` - SSE stream for market data

## Technologies Used

- [Cloudflare Workers](https://workers.cloudflare.com/) - Serverless runtime environment
- [Durable Objects](https://developers.cloudflare.com/durable-objects/) - Stateful, persistent objects
- [Server-Sent Events (SSE)](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) - Real-time data streaming
- [@solana/web3.js](https://github.com/solana-labs/solana-web3.js) - Solana blockchain interactions
- [TypeScript](https://www.typescriptlang.org/) - Type-safe JavaScript
- [Wrangler](https://developers.cloudflare.com/workers/wrangler/) - Cloudflare Workers CLI tool

## Project Structure

```
workers/
├── market-data-broadcaster/     # Durable Object for market data streaming
│   ├── src/
│   │   ├── index.ts            # Worker entry point
│   │   ├── MarketDataBroadcaster.ts  # Durable Object implementation
│   │   └── types/
│   │       └── market-data.ts   # TypeScript types
│   └── wrangler.toml           # Configuration file
└── rpc-service/                # Isolated RPC operations
    ├── src/
    │   └── index.ts            # RPC worker implementation
    ├── package.json            # Dependencies
    └── wrangler.toml           # Configuration file
```

## Troubleshooting

### Common Issues

1. **Deployment Order**: Always deploy the RPC service before the main application to ensure proper service binding.

2. **Service Binding Errors**: Ensure service binding names match in both worker configurations.

3. **Serialization Errors**: The RPC service was specifically designed to address `DataCloneError` issues with Solana RPC objects. If encountering these errors, ensure the RPC call is being made through the isolated service.

### Monitoring

Both services include built-in logging and can be monitored using:

```bash
# Tail logs for real-time monitoring
wrangler tail market-data-broadcaster
wrangler tail rpc-service
```

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request
