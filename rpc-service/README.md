# RPC Service Worker

Standalone Cloudflare Worker for isolated Solana RPC operations.

## Purpose

This worker runs in a separate V8 isolate from the main Pages deployment, preventing `RpcPromise` contamination when making Durable Object calls. This solves the `DataCloneError: Could not serialize object of type "RpcPromise"` issue.

## Endpoints

### POST /token-supply

Fetches token supply from Solana blockchain.

**Request:**

```json
{
  "tokenMint": "TokenMintAddress...",
  "rpcUrl": "https://api.mainnet-beta.solana.com"
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "amount": "1000000000000",
    "decimals": 9,
    "uiAmount": 1000,
    "uiAmountString": "1000"
  }
}
```

### GET /health

Health check endpoint.

## Deployment

```bash
# From workers/rpc-service directory
cd workers/rpc-service

# Install dependencies
pnpm install

# Deploy to Cloudflare
pnpm run deploy
```

## Environment Setup

After deployment, you need to:

1. Note the Worker URL (e.g., `https://rpc-service.your-subdomain.workers.dev`)
2. Add `RPC_WORKER_URL` environment variable to your Pages deployment:
   - Go to Cloudflare Dashboard → Pages → Settings → Environment Variables
   - Add: `RPC_WORKER_URL` = `https://rpc-service.your-subdomain.workers.dev`
   - Add for both Preview and Production environments

## Architecture

```
Helius Webhook (Pages) → External RPC Worker (separate isolate)
                                ↓
                          Solana RPC Call
                                ↓
                          Returns plain JSON
                                ↓
         Webhook continues → Durable Object (no contamination!)
```

## Why This Works

- **Separate V8 Isolate**: RPC Worker runs in completely different execution context
- **True Isolation**: Connection objects never touch Pages deployment
- **Clean Data**: Only plain JSON crosses the boundary
- **No DataCloneError**: Durable Objects can serialize all data cleanly
