// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { queryOptions } from '@tanstack/react-query'
import { qk } from '../keys'
import { apiFetch } from '@/api/client'

export interface SetupProgressState {
  orgInfo: boolean
  users: boolean
  ai: boolean
  programs: boolean
  dismissedAt: string | null
  /**
   * A step a module package registered, under its id. Absent until the step
   * has been completed once.
   */
  [moduleStep: string]: boolean | string | null | undefined
}

export interface SetupStatus {
  completed: boolean
  isAdmin: boolean
  progress: SetupProgressState
}

export const DEFAULT_SETUP_PROGRESS: SetupProgressState = {
  orgInfo: false,
  users: false,
  ai: false,
  programs: false,
  dismissedAt: null,
}

const DEFAULT_STATUS: SetupStatus = {
  completed: false,
  isAdmin: false,
  progress: DEFAULT_SETUP_PROGRESS,
}

/** First-run wizard state: which steps are done, and whether to show it. */
export function setupStatusQuery() {
  return queryOptions({
    queryKey: qk.collection('setup', 'status'),
    queryFn: async (): Promise<SetupStatus> => {
      try {
        const result = await apiFetch<{ data?: SetupStatus }>(
          '/api/v1/setup/status',
          { retry: false },
        )
        const data = result.data
        if (!data) return DEFAULT_STATUS
        // Progress predating a newly added step won't carry its flag —
        // fill the gaps so every step key is a real boolean.
        return {
          ...data,
          progress: { ...DEFAULT_SETUP_PROGRESS, ...data.progress },
        }
      } catch {
        return DEFAULT_STATUS
      }
    },
    staleTime: 30_000,
  })
}
