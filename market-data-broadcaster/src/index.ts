/**
 * Standalone Worker for MarketDataBroadcaster Durable Object
 * This worker is deployed separately and bound to the main Pages project
 */

// Import the Durable Object class
import { MarketDataBroadcaster } from './MarketDataBroadcaster';

// Export the Durable Object class
export { MarketDataBroadcaster };

// Worker fetch handler - forwards all requests to the Durable Object
export default {
  async fetch(request: Request, env: any): Promise<Response> {
    try {
      // Get or create the Durable Object instance (using 'global' as the name)
      const durableObjectId = env.MARKET_DATA_BROADCASTER.idFromName('global');
      const durableObject = env.MARKET_DATA_BROADCASTER.get(durableObjectId);

      // Forward the request to the Durable Object
      return await durableObject.fetch(request);
    } catch (error) {
      console.error('Worker error:', error);
      return new Response('Internal Server Error', { status: 500 });
    }
  },
};
