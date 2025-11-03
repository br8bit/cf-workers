import type {
  MarketDataUpdate,
  VolumeData,
  TokenMetrics,
  ClientConnection,
  BroadcastMessage,
  BroadcastMessageType,
} from './types/market-data';

/**
 * Durable Object for broadcasting real-time market data to connected clients
 * Maintains SSE connections and manages in-memory state for market data
 *
 * BACKPRESSURE HANDLING:
 * Implements three-tier strategy based on ReadableStream desiredSize:
 * 1. CLOSED (null): Client disconnected immediately
 * 2. HEALTHY (> 0): Messages sent normally
 * 3. BACKPRESSURE (≤ 0): Messages dropped, client kept connected for eventual consistency
 *
 * This approach balances memory protection with connection stability,
 * which is appropriate for ephemeral real-time market data.
 */
export class MarketDataBroadcaster {
  private state: DurableObjectState;
  private env: any;
  private connectedClients: Map<string, ClientConnection>;
  private volumeTracker: Map<string, VolumeData>;
  private latestMetrics: Map<string, TokenMetrics>;
  private processedSignatures: Set<string>;
  private readonly VOLUME_WINDOW = 24 * 60 * 60 * 1000; // 24 hours in milliseconds
  private readonly HEARTBEAT_INTERVAL = 30000; // 30 seconds
  private readonly CLIENT_TIMEOUT = 120000; // 2 minutes
  private readonly MAX_PROCESSED_SIGNATURES = 1000; // Keep last 1000 signatures
  private readonly ALARM_INTERVAL = 60000; // 1 minute
  private heartbeatTimer: number | null = null;
  private alarmChecked: boolean = false;

  constructor(state: DurableObjectState, env: any) {
    this.state = state;
    this.env = env;
    this.connectedClients = new Map();
    this.volumeTracker = new Map();
    this.latestMetrics = new Map();
    this.processedSignatures = new Set();

    // Start heartbeat
    this.startHeartbeat();
  }

  /**
   * Handle incoming requests to the Durable Object
   */
  async fetch(request: Request): Promise<Response> {
    // Ensure alarm is initialized once per DO instance lifecycle
    // This check runs after constructor and after wake from hibernation
    if (!this.alarmChecked) {
      try {
        const currentAlarm = await this.state.storage.getAlarm();
        if (currentAlarm === null) {
          await this.state.storage.setAlarm(Date.now() + this.ALARM_INTERVAL);
          console.log('Alarm scheduled for periodic cleanup');
        }
        this.alarmChecked = true;
      } catch (error) {
        console.error('Failed to initialize alarm:', error);
        // Don't throw - allow DO to continue operating
        // Inline cleanup in handleTrackVolume will still work
      }
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // Route requests based on path
      switch (path) {
        case '/broadcast':
          return this.handleBroadcast(request);

        case '/track-volume':
          return this.handleTrackVolume(request);

        case '/get-volume':
          return this.handleGetVolume(request);

        case '/get-metrics':
          return this.handleGetMetrics(request);

        case '/health':
          return this.handleHealth();

        case '/stream':
          return this.handleStream(request);

        case '/check-processed':
          return this.handleCheckProcessed(request);

        case '/mark-processed':
          return this.handleMarkProcessed(request);

        default:
          return new Response('Not found', { status: 404 });
      }
    } catch (error) {
      console.error('Error handling request:', error);
      return new Response('Internal server error', { status: 500 });
    }
  }

  /**
   * Handle SSE stream connection
   */
  private async handleStream(request: Request): Promise<Response> {
    const clientId = crypto.randomUUID();
    const encoder = new TextEncoder();

    // Create a ReadableStream that we can control
    let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;

    const stream = new ReadableStream({
      start(controller) {
        // Store the controller reference
        controllerRef = controller;

        // Send initial connection message immediately
        const connectionMessage = `data: ${JSON.stringify({ type: 'connected', clientId })}\n\n`;
        controller.enqueue(encoder.encode(connectionMessage));

        console.log(`Client ${clientId} connected`);
      },
      cancel: () => {
        // Client disconnected
        console.log(`Client ${clientId} stream cancelled`);

        // Clean up the client from our map
        this.connectedClients.delete(clientId);

        // Null out controller to prevent further enqueue attempts
        controllerRef = null;
      },
    });

    // Store client connection with sendMessage function
    this.connectedClients.set(clientId, {
      clientId,
      connectedAt: Date.now(),
      lastHeartbeat: Date.now(),
      sendMessage: (message: string) => {
        try {
          // Check if controller still exists
          if (!controllerRef) {
            this.connectedClients.delete(clientId);
            return;
          }

          const desiredSize = controllerRef.desiredSize;

          /**
           * Three-tier backpressure handling based on ReadableStream desiredSize:
           *
           * According to WHATWG Streams spec:
           * - desiredSize > 0:  Buffer has capacity, safe to send
           * - desiredSize === 0: Buffer at high water mark (full but not over)
           * - desiredSize < 0:   Buffer is over-full
           * - desiredSize === null: Stream is closed or errored
           *
           * Strategy for real-time market data:
           * 1. CLOSED (null):      Remove client immediately
           * 2. HEALTHY (> 0):      Send message normally
           * 3. BACKPRESSURE (≤ 0): Drop message, keep client connected
           *    - Real-time data is ephemeral; next update will arrive soon
           *    - Client stays connected for eventual consistency
           *    - Prevents memory buildup from slow clients
           */
          if (desiredSize === null) {
            // TIER 1: CLOSED - Stream is closed or errored, remove client
            this.connectedClients.delete(clientId);
            return;
          }

          if (desiredSize > 0) {
            // TIER 2: HEALTHY - Buffer has capacity, send message
            controllerRef.enqueue(encoder.encode(message));
          }

          // TIER 3: BACKPRESSURE (desiredSize <= 0) - Drop message, keep client
          // No action needed - message is silently dropped to prevent buffer overflow
        } catch (error) {
          console.error(`Failed to send message to client ${clientId}:`, error);
          this.connectedClients.delete(clientId);
        }
      },
    });

    // Handle client disconnect
    request.signal.addEventListener('abort', () => {
      console.log(`Client ${clientId} aborted`);
      this.connectedClients.delete(clientId);

      try {
        if (controllerRef) {
          controllerRef.close();
        }
      } catch {
        // Ignore close errors
      }
    });

    // Return SSE response
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  /**
   * Broadcast market data update to all connected clients
   */
  private async handleBroadcast(request: Request): Promise<Response> {
    const update = (await request.json()) as MarketDataUpdate;

    // Update latest metrics
    this.latestMetrics.set(update.tokenMint, {
      ...update,
      lastUpdate: Date.now(),
      updateCount: (this.latestMetrics.get(update.tokenMint)?.updateCount || 0) + 1,
    });

    // Broadcast to all connected clients
    const message: BroadcastMessage = {
      type: 'market-update' as BroadcastMessageType,
      data: update,
      timestamp: Date.now(),
    };

    await this.broadcastMessage(message);

    console.log(`Broadcasted update for ${update.tokenMint} to ${this.connectedClients.size} clients`);

    return new Response(JSON.stringify({ success: true, clientCount: this.connectedClients.size }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  /**
   * Track volume for 24h calculation
   */
  private async handleTrackVolume(request: Request): Promise<Response> {
    const body = (await request.json()) as { tokenMint: string; volume: number; timestamp: number };
    const { tokenMint, volume, timestamp } = body;

    // Get or create volume data
    let volumeData = this.volumeTracker.get(tokenMint);

    if (!volumeData) {
      volumeData = {
        amounts: [],
        total24h: 0,
      };
    }

    // Add new volume entry
    volumeData.amounts.push({ volume, timestamp });

    // Remove entries older than 24 hours (use server time to prevent manipulation)
    const now = Date.now();
    const cutoff = now - this.VOLUME_WINDOW;
    volumeData.amounts = volumeData.amounts.filter((entry) => entry.timestamp > cutoff);

    // Calculate new 24h total
    volumeData.total24h = volumeData.amounts.reduce((sum, entry) => sum + entry.volume, 0);

    // Update tracker
    this.volumeTracker.set(tokenMint, volumeData);

    return new Response(JSON.stringify({ success: true, volume24h: volumeData.total24h }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  /**
   * Get 24h volume for a token
   */
  private async handleGetVolume(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const tokenMint = url.searchParams.get('tokenMint');

    if (!tokenMint) {
      return new Response('Missing tokenMint parameter', { status: 400 });
    }

    const volumeData = this.volumeTracker.get(tokenMint);

    return new Response(
      JSON.stringify({
        tokenMint,
        volume24h: volumeData?.total24h || 0,
        dataPoints: volumeData?.amounts.length || 0,
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }

  /**
   * Get current metrics for a token
   */
  private async handleGetMetrics(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const tokenMint = url.searchParams.get('tokenMint');

    if (!tokenMint) {
      return new Response('Missing tokenMint parameter', { status: 400 });
    }

    const metrics = this.latestMetrics.get(tokenMint);

    if (!metrics) {
      return new Response(JSON.stringify({ error: 'Metrics not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify(metrics), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  /**
   * Health check endpoint
   */
  private handleHealth(): Response {
    return new Response(
      JSON.stringify({
        status: 'ok',
        clientCount: this.connectedClients.size,
        tokenCount: this.latestMetrics.size,
        volumeTrackerSize: this.volumeTracker.size,
        processedSignaturesCount: this.processedSignatures.size,
        timestamp: Date.now(),
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }

  /**
   * Check if a webhook signature has already been processed
   */
  private handleCheckProcessed(request: Request): Response {
    const url = new URL(request.url);
    const signature = url.searchParams.get('signature');

    if (!signature) {
      return new Response(JSON.stringify({ error: 'Missing signature parameter' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const isProcessed = this.processedSignatures.has(signature);

    return new Response(
      JSON.stringify({
        signature,
        processed: isProcessed,
      }),
      {
        status: isProcessed ? 200 : 404,
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }

  /**
   * Mark a webhook signature as processed
   * Implements simple LRU-like cleanup by removing oldest entries when limit is reached
   */
  private async handleMarkProcessed(request: Request): Promise<Response> {
    const body = (await request.json()) as { signature: string };
    const { signature } = body;

    if (!signature) {
      return new Response(JSON.stringify({ error: 'Missing signature' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Add signature to the set
    this.processedSignatures.add(signature);

    // Simple cleanup: if we exceed max size, remove oldest entries
    // Since Set maintains insertion order, we can remove the first entries
    if (this.processedSignatures.size > this.MAX_PROCESSED_SIGNATURES) {
      const toRemove = this.processedSignatures.size - this.MAX_PROCESSED_SIGNATURES;
      const iterator = this.processedSignatures.values();

      for (let i = 0; i < toRemove; i++) {
        const first = iterator.next().value;

        if (first) {
          this.processedSignatures.delete(first);
        }
      }

      console.log(`Cleaned up ${toRemove} old processed signatures`);
    }

    return new Response(
      JSON.stringify({
        success: true,
        signature,
        totalProcessed: this.processedSignatures.size,
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }

  /**
   * Broadcast a message to all connected clients
   */
  private async broadcastMessage(message: BroadcastMessage): Promise<void> {
    const sseMessage = `data: ${JSON.stringify(message)}\n\n`;
    const clientsToRemove: string[] = [];

    // Log broadcast details for debugging
    if (message.type === 'heartbeat') {
      console.log(`Broadcasting heartbeat to ${this.connectedClients.size} clients`);
    } else {
      console.log(
        `Broadcasting ${message.type} to ${this.connectedClients.size} clients`,
        message.type === 'market-update' ? `(token: ${message.data?.tokenMint})` : '',
      );
    }

    // Send message to all connected clients
    for (const [clientId, client] of this.connectedClients.entries()) {
      try {
        client.sendMessage(sseMessage);
        // Update last heartbeat on successful send
        client.lastHeartbeat = Date.now();
      } catch (error) {
        // Client connection is broken, mark for removal
        console.error(`Failed to send message to client ${clientId}:`, error);
        clientsToRemove.push(clientId);
      }
    }

    // Clean up failed connections
    for (const clientId of clientsToRemove) {
      this.connectedClients.delete(clientId);
      console.log(`Removed failed client: ${clientId}`);
    }
  }

  /**
   * Start periodic heartbeat to keep connections alive
   */
  private startHeartbeat(): void {
    if (this.heartbeatTimer) {
      return;
    }

    // Clean up stale clients and send heartbeats
    const heartbeat = async () => {
      const now = Date.now();

      // Remove stale clients
      for (const [clientId, client] of this.connectedClients.entries()) {
        if (now - client.lastHeartbeat > this.CLIENT_TIMEOUT) {
          console.log(`Removing stale client: ${clientId}`);
          this.connectedClients.delete(clientId);
        }
      }

      // Send heartbeat to remaining clients
      if (this.connectedClients.size > 0) {
        const message: BroadcastMessage = {
          type: 'heartbeat' as BroadcastMessageType,
          timestamp: now,
        };

        await this.broadcastMessage(message);
      }
    };

    // Schedule heartbeat
    this.heartbeatTimer = setInterval(heartbeat, this.HEARTBEAT_INTERVAL) as any;
  }

  /**
   * Alarm handler for periodic cleanup
   * Automatically called by Cloudflare when alarm fires
   */
  async alarm(): Promise<void> {
    const startTime = Date.now();
    const now = Date.now();
    const cutoff = now - this.VOLUME_WINDOW;

    console.log('Running periodic cleanup', {
      timestamp: new Date(now).toISOString(),
      volumeTrackerSize: this.volumeTracker.size,
      connectedClients: this.connectedClients.size,
      processedSignatures: this.processedSignatures.size,
    });

    try {
      // Track cleanup statistics
      let tokensRemoved = 0;
      let dataPointsRemoved = 0;

      // Clean up old volume data
      for (const [tokenMint, volumeData] of this.volumeTracker.entries()) {
        const originalLength = volumeData.amounts.length;
        volumeData.amounts = volumeData.amounts.filter((entry) => entry.timestamp > cutoff);
        volumeData.total24h = volumeData.amounts.reduce((sum, entry) => sum + entry.volume, 0);

        dataPointsRemoved += originalLength - volumeData.amounts.length;

        if (volumeData.amounts.length === 0) {
          this.volumeTracker.delete(tokenMint);
          tokensRemoved++;
        }
      }

      const duration = Date.now() - startTime;

      console.log('Periodic cleanup completed', {
        duration: `${duration}ms`,
        tokensRemoved,
        dataPointsRemoved,
        remainingTokens: this.volumeTracker.size,
      });
    } catch (error) {
      console.error('Error during periodic cleanup:', error);
      // Continue to reschedule alarm even if cleanup fails
    }

    // Always schedule next alarm, even if cleanup fails
    try {
      await this.state.storage.setAlarm(Date.now() + this.ALARM_INTERVAL);
    } catch (error) {
      console.error('Failed to reschedule alarm:', error);
      // If this fails, alarm chain is broken - log critically
      console.error('CRITICAL: Alarm chain broken, periodic cleanup will not continue');
    }
  }
}
