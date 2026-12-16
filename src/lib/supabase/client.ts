import { createBrowserClient } from '@supabase/ssr'

let _client: ReturnType<typeof createBrowserClient> | null = null

/**
 * Returns the singleton browser Supabase client for the current browser context.
 * Prevents duplicate WebSocket connections and redundant client initialization across rerenders.
 */
export function createClient() {
  if (_client) return _client

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co'
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'placeholder-key'

  _client = createBrowserClient(url, key)
  return _client
}

export function getSupabaseBrowserClient() {
  return createClient()
}

/**
 * Safely unsubscribes and removes all active Realtime channels on the browser singleton
 * (used on logout or account switch without tearing down the client singleton itself).
 */
export async function removeAllBrowserRealtimeChannels(): Promise<void> {
  if (!_client) return
  try {
    await _client.removeAllChannels()
  } catch {
    // Best-effort cleanup during logout/navigation
  }
}

export function getBrowserRealtimeChannelCount(): number {
  if (!_client || typeof _client.getChannels !== 'function') return 0
  return _client.getChannels().length
}
