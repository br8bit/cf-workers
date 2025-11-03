/**
 * Type definitions for real-time market data
 */

/**
 * Market data update structure
 * Sent from webhook receiver to Durable Object and then to clients
 */
export interface MarketDataUpdate {
  /** Token mint address */
  tokenMint: string;

  /** Current price in USD */
  price: string;

  /** Market capitalization in USD */
  marketCap: string;

  /** 24-hour trading volume in USD */
  volume24h: string;

  /** Total liquidity locked in pools */
  liquidity: string;

  /** 24-hour price change percentage */
  priceChange24h: string;

  /** Timestamp of the update */
  timestamp: number;
}

/**
 * Volume tracking data for calculating 24h metrics
 */
export interface VolumeData {
  /** Array of volume entries with timestamps */
  amounts: Array<{
    /** Volume amount in USD */
    volume: number;
    /** Unix timestamp in milliseconds */
    timestamp: number;
  }>;

  /** Calculated 24h total volume */
  total24h: number;
}

/**
 * Token metrics stored in Durable Object memory
 */
export interface TokenMetrics extends MarketDataUpdate {
  /** Last update timestamp */
  lastUpdate: number;

  /** Number of updates received */
  updateCount: number;
}

/**
 * Client connection information
 */
export interface ClientConnection {
  /** Unique client ID */
  clientId: string;

  /** Connection timestamp */
  connectedAt: number;

  /** Last heartbeat timestamp */
  lastHeartbeat: number;

  /** Function to send SSE messages to this client */
  sendMessage: (message: string) => void;
}

/**
 * Broadcast message types
 */
export enum BroadcastMessageType {
  /** Market data update */
  MARKET_UPDATE = 'market-update',

  /** Heartbeat/keepalive */
  HEARTBEAT = 'heartbeat',

  /** Connection established */
  CONNECTED = 'connected',

  /** Error message */
  ERROR = 'error',
}

/**
 * Broadcast message structure
 */
export interface BroadcastMessage {
  /** Message type */
  type: BroadcastMessageType;

  /** Message payload */
  data?: any;

  /** Timestamp */
  timestamp: number;
}

/**
 * Helius webhook payload structure (enhanced type)
 */
export interface HeliusWebhookPayload {
  /** Webhook ID */
  webhookID: string;

  /** Transaction signature */
  signature: string;

  /** Transaction type */
  type: string;

  /** Slot number */
  slot: number;

  /** Block time */
  blockTime: number;

  /** Account data (for account subscriptions) */
  accountData?: Array<{
    /** Account address */
    account: string;

    /** Native balance change */
    nativeBalanceChange: number;

    /** Token balance changes */
    tokenBalanceChanges?: Array<{
      /** Token mint */
      mint: string;

      /** Raw token amount change */
      rawTokenAmount: {
        tokenAmount: string;
        decimals: number;
      };

      /** User account */
      userAccount: string;
    }>;
  }>;

  /** Native transfers */
  nativeTransfers?: Array<{
    /** From address */
    fromUserAccount: string;

    /** To address */
    toUserAccount: string;

    /** Amount in lamports */
    amount: number;
  }>;

  /** Token transfers */
  tokenTransfers?: Array<{
    /** From address */
    fromUserAccount: string;

    /** To address */
    toUserAccount: string;

    /** From token account */
    fromTokenAccount: string;

    /** To token account */
    toTokenAccount: string;

    /** Token amount */
    tokenAmount: number;

    /** Decimals */
    decimals: number;

    /** Token mint */
    mint: string;
  }>;

  /** Swap information (if transaction is a swap) */
  swap?: {
    /** Native input amount */
    nativeInput?: {
      account: string;
      amount: string;
    };

    /** Native output amount */
    nativeOutput?: {
      account: string;
      amount: string;
    };

    /** Token inputs */
    tokenInputs?: Array<{
      /** Token mint */
      mint: string;

      /** Raw amount */
      rawTokenAmount: {
        tokenAmount: string;
        decimals: number;
      };

      /** User account */
      userAccount: string;
    }>;

    /** Token outputs */
    tokenOutputs?: Array<{
      /** Token mint */
      mint: string;

      /** Raw amount */
      rawTokenAmount: {
        tokenAmount: string;
        decimals: number;
      };

      /** User account */
      userAccount: string;
    }>;

    /** Program info */
    programInfo?: {
      source: string;
      account: string;
      programName: string;
      instructionName: string;
    };
  };

  /** Instructions */
  instructions?: Array<{
    programId: string;
    data: string;
    accounts: string[];
  }>;

  /** Events */
  events?: {
    [key: string]: any;
  };
}

/**
 * Helius webhook creation request
 */
export interface CreateWebhookRequest {
  /** Webhook URL to receive events */
  webhookURL: string;

  /** Transaction types to monitor */
  transactionTypes: string[];

  /** Account addresses to monitor */
  accountAddresses: string[];

  /** Webhook type */
  webhookType: 'enhanced' | 'raw' | 'discord';

  /** Authentication header */
  authHeader?: string;
}

/**
 * Helius webhook creation response
 */
export interface CreateWebhookResponse {
  /** Webhook ID */
  webhookID: string;

  /** Webhook URL */
  webhookURL: string;

  /** Transaction types */
  transactionTypes: string[];

  /** Account addresses */
  accountAddresses: string[];

  /** Webhook type */
  webhookType: string;

  /** Creation timestamp */
  createdAt: string;
}

/**
 * Parsed swap data from Helius webhook
 */
export interface ParsedSwapData {
  /** Token mint that was swapped */
  tokenMint: string;

  /** SOL amount in the swap (regardless of direction) */
  solAmount: number;

  /** Token amount in the swap (regardless of direction) */
  tokenAmount: number;

  /** Calculated price in SOL (solAmount / tokenAmount) */
  price: number;

  /** Calculated price in USD (price * SOL/USD rate) */
  priceUsd?: number;

  /** USD value of the swap transaction */
  usdValue?: number;

  /** DEX program that processed the swap */
  dexProgram?: string;

  /** Transaction signature */
  signature: string;

  /** Block timestamp */
  timestamp: number;
}
