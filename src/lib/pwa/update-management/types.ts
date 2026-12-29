export type UpdateState =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'update_available'
  | 'deferred_unsafe'
  | 'activating'
  | 'updated_other_tab'
  | 'error'
  | 'unsupported'

export type MultiTabSafetyStatus =
  | 'single'
  | 'all_safe'
  | 'blocked'
  | 'unresponsive'
  | 'unknown'

export interface UpdateSafetyResult {
  safe: boolean
  reasons: string[]
  pendingCount: number
  draftCount: number
  activeBlockers: string[]
  otherTabStatus: MultiTabSafetyStatus
}

export interface UpdateSnapshot {
  state: UpdateState
  currentVersion: string
  availableVersion: string | null
  dismissed: boolean
  reasons: string[]
  errorMessage: string | null
  lastCheckedAt: number | null
}

export type UpdateCoordinationMessage =
  | {
      type: 'SAFETY_PING'
      requestId: string
      senderId: string
    }
  | {
      type: 'SAFETY_PONG'
      requestId: string
      senderId: string
      safe: boolean
      reason?: string
    }
  | {
      type: 'UPDATE_ACTIVATING'
      version: string
      senderId: string
    }
