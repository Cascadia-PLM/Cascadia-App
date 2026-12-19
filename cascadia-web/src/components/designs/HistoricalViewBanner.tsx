// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { ArrowLeft, Clock } from 'lucide-react'
import type { VersionContext } from '@/hooks/useVersionContext'
import { Button } from '@/components/ui'

interface HistoricalViewBannerProps {
  context: VersionContext
  onReturnToCurrent: () => void
}

export function HistoricalViewBanner({
  context,
  onReturnToCurrent,
}: HistoricalViewBannerProps) {
  // Get display label for context
  const getContextLabel = () => {
    if (context.type === 'tag') {
      return context.tagName || `Tag ${context.tagId?.slice(0, 8)}`
    }
    if (context.type === 'commit') {
      return `Commit ${context.commitId?.slice(0, 8)}`
    }
    return 'Historical State'
  }

  return (
    <div className="bg-warning-soft border border-warning-border rounded-lg p-4 mb-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-warning-soft rounded-full">
            <Clock className="h-5 w-5 text-warning-fg" />
          </div>
          <div>
            <h3 className="font-semibold text-warning-fg">
              VIEWING HISTORICAL STATE
            </h3>
            <p className="text-sm text-warning-fg">{getContextLabel()}</p>
          </div>
        </div>

        <Button
          variant="outline"
          onClick={onReturnToCurrent}
          className="border-warning-border text-warning-fg hover:bg-warning-soft"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Return to Current
        </Button>
      </div>

      <div className="mt-3 text-sm text-warning-fg">
        All data shown reflects the state at this point in time. Edit and create
        actions are disabled.
      </div>
    </div>
  )
}
