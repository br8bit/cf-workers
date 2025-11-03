import { Connection, PublicKey } from "@solana/web3.js";

/**
 * Standalone RPC Worker for Solana Operations
 *
 * This worker runs in a completely separate V8 isolate from the main
 * Pages deployment, preventing RpcPromise contamination when calling
 * Durable Objects.
 *
 * Endpoint: POST /token-supply
 * Body: { tokenMint: string, rpcUrl: string }
 * Returns: { success: boolean, data: { amount, decimals, ... } }
 */

interface Env {
  // Environment variables will be available here
  HELIUS_RPC_URL?: string;
}

interface TokenSupplyRequest {
  tokenMint: string;
  rpcUrl: string;
}

interface TokenSupplyResponse {
  success: boolean;
  data?: {
    amount: string;
    decimals: number;
    uiAmount: number | null;
    uiAmountString: string | null;
  };
  error?: string;
  details?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    // Health check endpoint
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return Response.json({ status: "healthy", service: "rpc-service" });
    }

    // Only accept POST requests
    if (request.method !== "POST") {
      return Response.json(
        { error: "Method not allowed" } as TokenSupplyResponse,
        { status: 405 }
      );
    }

    // Token supply endpoint
    if (url.pathname !== "/token-supply") {
      return Response.json({ error: "Not found" } as TokenSupplyResponse, {
        status: 404,
      });
    }

    try {
      const body = await request.json();
      const { tokenMint, rpcUrl } = body;

      if (!tokenMint || !rpcUrl) {
        return Response.json(
          {
            success: false,
            error: "Missing required fields: tokenMint, rpcUrl",
          } as TokenSupplyResponse,
          { status: 400 }
        );
      }

      console.log(`[RPC-Worker] Fetching token supply for ${tokenMint}`);

      // Create Connection in this isolated worker context
      const connection = new Connection(rpcUrl, "confirmed");

      try {
        const mintPublicKey = new PublicKey(tokenMint);
        const supply = await connection.getTokenSupply(mintPublicKey);

        if (!supply || !supply.value) {
          console.warn(`[RPC-Worker] No supply data for token ${tokenMint}`);
          return Response.json(
            {
              success: false,
              error: "No supply data available",
            } as TokenSupplyResponse,
            { status: 404 }
          );
        }

        // Extract ONLY plain data - no Connection references
        const plainData = {
          amount: supply.value.amount,
          decimals: supply.value.decimals,
          uiAmount: supply.value.uiAmount,
          uiAmountString: supply.value.uiAmountString,
        };

        console.log(
          `[RPC-Worker] Successfully fetched supply for ${tokenMint}`,
          {
            decimals: plainData.decimals,
            amount: plainData.amount.substring(0, 20) + "...",
          }
        );

        // Return ONLY plain JSON - no Connection, no Promises
        return Response.json(
          {
            success: true,
            data: plainData,
          } as TokenSupplyResponse,
          {
            headers: {
              "Access-Control-Allow-Origin": "*",
              "Content-Type": "application/json",
            },
          }
        );
      } catch (rpcError) {
        console.error("[RPC-Worker] RPC error fetching token supply", rpcError);

        const errorMessage =
          rpcError instanceof Error ? rpcError.message : "Unknown RPC error";

        return Response.json(
          {
            success: false,
            error: "RPC call failed",
            details: errorMessage,
          } as TokenSupplyResponse,
          { status: 500 }
        );
      }
      // Connection goes out of scope here and can be garbage collected
    } catch (error) {
      console.error("[RPC-Worker] Error in token supply endpoint", error);

      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";

      return Response.json(
        {
          success: false,
          error: "Internal server error",
          details: errorMessage,
        } as TokenSupplyResponse,
        { status: 500 }
      );
    }
  },
};
