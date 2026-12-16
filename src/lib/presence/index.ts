import { createClient } from '@/lib/supabase/client'
import type { RealtimeChannel } from '@supabase/supabase-js'

export interface PresencePayload {
  userId: string
  employeeId: string
  name: string
  onlineAt: string
}

/**
 * Creates and tracks online presence on the global 'erp-presence' channel.
 * Guards against React Strict Mode / unmount races so stale SUBSCRIBED or sync
 * callbacks cannot track or emit updates after cleanup.
 */
export function createPresenceChannel(
  user: { id: string; employeeId: string; name: string },
  onPresenceSync?: (activeUserIds: string[]) => void
): { channel: RealtimeChannel; cleanup: () => void } {
  const supabase = createClient()
  let isActive = true

  // Ensure any lingering prior 'erp-presence' channel is removed before creating a fresh one
  if (typeof supabase.getChannels === 'function') {
    for (const existing of supabase.getChannels()) {
      if (existing.topic === 'realtime:erp-presence' || existing.topic === 'erp-presence') {
        supabase.removeChannel(existing).catch(() => {})
      }
    }
  }

  const channel = supabase.channel('erp-presence', {
    config: {
      presence: {
        key: user.id,
      },
    },
  })

  channel
    .on('presence', { event: 'sync' }, () => {
      if (!isActive) return
      const state = channel.presenceState()
      const onlineIds = Object.keys(state)
      if (onPresenceSync) {
        onPresenceSync(onlineIds)
      }
    })
    .subscribe(async (status) => {
      if (!isActive) return
      if (status === 'SUBSCRIBED') {
        try {
          await channel.track({
            userId: user.id,
            employeeId: user.employeeId,
            name: user.name,
            onlineAt: new Date().toISOString(),
          })
        } catch {
          // Ignore track errors when channel closes concurrently
        }
      }
    })

  const cleanup = () => {
    isActive = false
    channel.untrack().catch(() => {})
    supabase.removeChannel(channel).catch(() => {})
  }

  return { channel, cleanup }
}
