'use client'

import * as React from 'react'
import { createPresenceChannel } from '@/lib/presence'
import { setActiveAnalyticsCacheUser } from '@/lib/offline/phase3-cache-db'
import { removeAllBrowserRealtimeChannels } from '@/lib/supabase/client'
import {
  HEARTBEAT_BROADCAST_CHANNEL,
  HEARTBEAT_INTERVAL_MS,
  performApplicationHeartbeat,
  writeHeartbeatMeta,
  readHeartbeatMeta,
  type HeartbeatBroadcastMessage,
} from '@/lib/refresh/policies'
import type { CurrentUser } from '@/types'

interface PresenceContextType {
  onlineUserIds: string[]
  isUserOnline: (userId: string) => boolean
}

const PresenceContext = React.createContext<PresenceContextType>({
  onlineUserIds: [],
  isUserOnline: () => false,
})

export function PresenceProvider({
  user,
  children,
}: {
  user: CurrentUser
  children: React.ReactNode
}) {
  const [onlineUserIds, setOnlineUserIds] = React.useState<string[]>([])

  // Stabilize Presence dependencies using primitive user identifiers so layout rerenders
  // and ordinary navigation do not tear down and recreate the 'erp-presence' WebSocket channel.
  const userId = user?.id ?? null
  const employeeId = user?.profile?.employee_id ?? ''
  const userName = user?.profile?.name ?? ''

  React.useEffect(() => {
    setActiveAnalyticsCacheUser(userId)

    if (!userId) {
      setOnlineUserIds([])
      void removeAllBrowserRealtimeChannels()
      return
    }

    // Connect to Supabase Realtime Presence
    const { cleanup } = createPresenceChannel(
      {
        id: userId,
        employeeId,
        name: userName,
      },
      (activeIds) => {
        setOnlineUserIds(activeIds)
      }
    )

    return () => {
      cleanup()
      setOnlineUserIds([])
    }
  }, [userId, employeeId, userName])

  // Hourly HTTP heartbeat decoupled from WebSocket presence and object-reference churn
  React.useEffect(() => {
    if (!userId) return

    const inFlightRef = { current: false }
    const authHaltedRef = { current: false }
    let intervalId: ReturnType<typeof setInterval> | null = null

    const stopHeartbeatTimer = () => {
      if (intervalId !== null) {
        clearInterval(intervalId)
        intervalId = null
      }
    }

    // Clear stale cross-tab auth-halted marker when protected shell mounts cleanly
    const existingMeta = readHeartbeatMeta(userId)
    if (existingMeta.authHalted) {
      writeHeartbeatMeta(userId, { lastBeatAt: existingMeta.lastBeatAt, authHalted: false })
    }

    const triggerHeartbeat = () => {
      if (authHaltedRef.current) {
        stopHeartbeatTimer()
        return
      }
      void performApplicationHeartbeat({
        userId,
        intervalMs: HEARTBEAT_INTERVAL_MS,
        inFlightRef,
        authHaltedRef,
        onAuthHalted: stopHeartbeatTimer,
      })
    }

    intervalId = setInterval(triggerHeartbeat, HEARTBEAT_INTERVAL_MS)

    const handleOnline = () => {
      // Only send a single due heartbeat on reconnect — never replay missed intervals
      triggerHeartbeat()
    }
    window.addEventListener('online', handleOnline)

    let channel: BroadcastChannel | null = null
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(HEARTBEAT_BROADCAST_CHANNEL)
        channel.onmessage = (event: MessageEvent<HeartbeatBroadcastMessage>) => {
          const msg = event.data
          if (!msg || msg.userId !== userId) return
          if (msg.type === 'auth_halted') {
            authHaltedRef.current = true
            stopHeartbeatTimer()
          }
        }
      } catch {
        channel = null
      }
    }

    return () => {
      stopHeartbeatTimer()
      window.removeEventListener('online', handleOnline)
      if (channel) {
        try {
          channel.close()
        } catch {
          // Ignore channel close errors
        }
      }
    }
  }, [userId])

  const isUserOnline = React.useCallback(
    (userId: string) => onlineUserIds.includes(userId),
    [onlineUserIds]
  )

  return (
    <PresenceContext.Provider value={{ onlineUserIds, isUserOnline }}>
      {children}
    </PresenceContext.Provider>
  )
}

export function usePresence() {
  return React.useContext(PresenceContext)
}
