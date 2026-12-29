import type { MultiTabSafetyStatus, UpdateCoordinationMessage } from './types'

export const UPDATE_BROADCAST_CHANNEL_NAME = 'gms_mcd_erp_sw_update_v1'
const DEFAULT_PING_TIMEOUT_MS = 600

function isValidMessage(value: unknown): value is UpdateCoordinationMessage {
  if (!value || typeof value !== 'object') return false
  const msg = value as Record<string, unknown>
  if (typeof msg.senderId !== 'string' || msg.senderId.length === 0) return false
  if (msg.type === 'SAFETY_PING') {
    return typeof msg.requestId === 'string' && msg.requestId.length > 0
  }
  if (msg.type === 'SAFETY_PONG') {
    return (
      typeof msg.requestId === 'string' &&
      msg.requestId.length > 0 &&
      typeof msg.safe === 'boolean'
    )
  }
  if (msg.type === 'UPDATE_ACTIVATING') {
    return typeof msg.version === 'string'
  }
  return false
}

export interface MultiTabCoordinatorOptions {
  channelName?: string
  senderId: string
  checkLocalSafety: () => Promise<{ safe: boolean; reasons: string[] }>
  getTotalClientCount: () => Promise<number | null>
  onRemoteUpdateActivating?: (version: string) => void
  pingTimeoutMs?: number
  customChannelFactory?: (name: string) => BroadcastChannel
}

/**
 * Payload-free cross-tab coordination for safe Service Worker activation.
 * Never transmits transaction data, user IDs, or credentials over BroadcastChannel.
 */
export function createUpdateCoordinator(options: MultiTabCoordinatorOptions) {
  let channel: BroadcastChannel | null = null
  const pendingPings = new Map<
    string,
    {
      responders: Map<string, { safe: boolean; reason?: string }>
    }
  >()

  const supported =
    typeof options.customChannelFactory === 'function' ||
    typeof BroadcastChannel !== 'undefined'

  if (supported) {
    try {
      channel = options.customChannelFactory
        ? options.customChannelFactory(options.channelName ?? UPDATE_BROADCAST_CHANNEL_NAME)
        : new BroadcastChannel(options.channelName ?? UPDATE_BROADCAST_CHANNEL_NAME)

      channel.onmessage = async (event: MessageEvent<unknown>) => {
        const data = event.data
        if (!isValidMessage(data) || data.senderId === options.senderId) return

        if (data.type === 'SAFETY_PING') {
          let safe = false
          let reason: string | undefined = 'Unable to verify tab safety.'
          try {
            const local = await options.checkLocalSafety()
            safe = local.safe
            reason = local.reasons[0]
          } catch {
            safe = false
          }
          try {
            channel?.postMessage({
              type: 'SAFETY_PONG',
              requestId: data.requestId,
              senderId: options.senderId,
              safe,
              reason,
            } satisfies UpdateCoordinationMessage)
          } catch {
            // Ignore channel close race
          }
          return
        }

        if (data.type === 'SAFETY_PONG') {
          const ping = pendingPings.get(data.requestId)
          if (ping) {
            ping.responders.set(data.senderId, {
              safe: data.safe,
              reason: data.reason,
            })
          }
          return
        }

        if (data.type === 'UPDATE_ACTIVATING') {
          options.onRemoteUpdateActivating?.(data.version)
        }
      }
    } catch {
      channel = null
    }
  }

  return {
    async verifyOtherTabsSafe(): Promise<{
      status: MultiTabSafetyStatus
      reasons: string[]
    }> {
      const totalClients = await options.getTotalClientCount()
      if (totalClients === null) {
        return {
          status: 'unknown',
          reasons: ['Could not verify other open browser tabs. Update deferred.'],
        }
      }

      if (totalClients <= 1) {
        return { status: 'single', reasons: [] }
      }

      if (!channel) {
        return {
          status: 'unknown',
          reasons: ['Multiple tabs appear open, but tab coordination is unavailable.'],
        }
      }

      const requestId = `upd-${options.senderId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const entry = { responders: new Map<string, { safe: boolean; reason?: string }>() }
      pendingPings.set(requestId, entry)

      try {
        channel.postMessage({
          type: 'SAFETY_PING',
          requestId,
          senderId: options.senderId,
        } satisfies UpdateCoordinationMessage)
      } catch {
        pendingPings.delete(requestId)
        return {
          status: 'unknown',
          reasons: ['Failed to coordinate with other open tabs. Update deferred.'],
        }
      }

      await new Promise((resolve) =>
        setTimeout(resolve, options.pingTimeoutMs ?? DEFAULT_PING_TIMEOUT_MS)
      )
      pendingPings.delete(requestId)

      const blockedReasons: string[] = []
      for (const resp of entry.responders.values()) {
        if (!resp.safe) {
          blockedReasons.push(
            resp.reason || 'Another open tab has unsaved or pending work.'
          )
        }
      }
      if (blockedReasons.length > 0) {
        return { status: 'blocked', reasons: blockedReasons }
      }

      // Fail closed if any open window client failed to respond
      const expectedOtherTabs = totalClients - 1
      if (entry.responders.size < expectedOtherTabs) {
        return {
          status: 'unresponsive',
          reasons: [
            'Another open tab did not respond to the safety check. Update deferred.',
          ],
        }
      }

      return { status: 'all_safe', reasons: [] }
    },

    notifyActivating(version: string): void {
      try {
        channel?.postMessage({
          type: 'UPDATE_ACTIVATING',
          version,
          senderId: options.senderId,
        } satisfies UpdateCoordinationMessage)
      } catch {
        // Ignore broadcast errors
      }
    },

    dispose(): void {
      pendingPings.clear()
      try {
        channel?.close()
      } catch {
        // Ignore close errors
      }
      channel = null
    },
  }
}
