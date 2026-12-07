'use client'

import * as React from 'react'
import { getSupabaseBrowserClient } from '@/lib/supabase/client'

export type RealtimeChannelHealth =
  | 'connecting'
  | 'subscribed'
  | 'disconnected'

interface UseDigitalDisplayRealtimeOptions {
  enabled?: boolean
  onInventoryChange: () => void
  onSettingsChange: () => void
  onOrganogramChange: () => void
  onConnectionHealthChange?: (health: RealtimeChannelHealth) => void
  inventoryDebounceMs?: number
}

/**
 * Shared single-channel Supabase Realtime subscription for the Digital Display Board.
 * Consolidates transaction tables, BNR, system_settings, and organogram entity tables
 * into one debounced channel with strict cleanup to avoid memory/timer leaks on 24/7 TVs.
 */
export function useDigitalDisplayRealtime({
  enabled = true,
  onInventoryChange,
  onSettingsChange,
  onOrganogramChange,
  onConnectionHealthChange,
  inventoryDebounceMs = 3000,
}: UseDigitalDisplayRealtimeOptions) {
  const onInventoryRef = React.useRef(onInventoryChange)
  onInventoryRef.current = onInventoryChange

  const onSettingsRef = React.useRef(onSettingsChange)
  onSettingsRef.current = onSettingsChange

  const onOrganogramRef = React.useRef(onOrganogramChange)
  onOrganogramRef.current = onOrganogramChange

  const onHealthRef = React.useRef(onConnectionHealthChange)
  onHealthRef.current = onConnectionHealthChange

  const invTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const settingsTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const orgTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const uidRef = React.useRef(`dd-${Math.random().toString(36).slice(2, 9)}`)

  const triggerInventory = React.useCallback(() => {
    if (invTimerRef.current) clearTimeout(invTimerRef.current)
    invTimerRef.current = setTimeout(() => {
      onInventoryRef.current()
    }, inventoryDebounceMs)
  }, [inventoryDebounceMs])

  const triggerSettings = React.useCallback(() => {
    if (settingsTimerRef.current) clearTimeout(settingsTimerRef.current)
    settingsTimerRef.current = setTimeout(() => {
      onSettingsRef.current()
    }, 500)
  }, [])

  const triggerOrganogram = React.useCallback(() => {
    if (orgTimerRef.current) clearTimeout(orgTimerRef.current)
    orgTimerRef.current = setTimeout(() => {
      onOrganogramRef.current()
    }, 1500)
  }, [])

  React.useEffect(() => {
    if (!enabled) return

    const supabase = getSupabaseBrowserClient()
    let active = true
    let hadDisconnect = false

    const channel = supabase
      .channel(`digital-display-${uidRef.current}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'needle_running_transactions' },
        triggerInventory
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'needle_new_transactions' },
        triggerInventory
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'needle_idle_transactions' },
        triggerInventory
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'needle_bnr_records' },
        triggerInventory
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'system_settings' },
        triggerSettings
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        triggerOrganogram
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'roles' },
        triggerOrganogram
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'designations' },
        triggerOrganogram
      )
      .subscribe((status: string) => {
        if (!active) return
        if (status === 'SUBSCRIBED') {
          onHealthRef.current?.('subscribed')
          if (hadDisconnect) {
            hadDisconnect = false
            onInventoryRef.current()
          }
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          hadDisconnect = true
          onHealthRef.current?.('disconnected')
        } else {
          onHealthRef.current?.('connecting')
        }
      })

    return () => {
      active = false
      if (invTimerRef.current) clearTimeout(invTimerRef.current)
      if (settingsTimerRef.current) clearTimeout(settingsTimerRef.current)
      if (orgTimerRef.current) clearTimeout(orgTimerRef.current)
      supabase.removeChannel(channel).catch(() => {})
    }
  }, [enabled, triggerInventory, triggerSettings, triggerOrganogram])
}
