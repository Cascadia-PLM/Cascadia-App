// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useRef } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ClipboardCheck, Clock, PlayCircle } from 'lucide-react'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { StateBadge } from '@/components/items/StateBadge'
import { partWorkInstructionsQuery } from '@/query/manufacturing-queries'

interface WorkInstructionForPart {
  attachmentId: string
  inheritToMBOM: boolean
  attachedAt: string
  id: string
  itemNumber: string
  name: string
  revision: string
  state: string
  description?: string
  estimatedTime?: number
  difficulty?: string
}

interface WorkInstructionsForPartPanelProps {
  partId: string
  onError?: (error: Error) => void
}

const difficultyColors: Record<
  string,
  'default' | 'secondary' | 'success' | 'warning' | 'destructive'
> = {
  Easy: 'success',
  Medium: 'warning',
  Hard: 'destructive',
}

const formatTime = (minutes?: number) => {
  if (!minutes) return null
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`
}

export function WorkInstructionsForPartPanel({
  partId,
  onError,
}: WorkInstructionsForPartPanelProps) {
  const {
    data: workInstructions = [],
    isPending: loading,
    error,
  } = useQuery(partWorkInstructionsQuery<WorkInstructionForPart>(partId))

  // The host decides how a load failure is surfaced (the part page raises a
  // toast). Held in a ref so the report is keyed on the error alone: the
  // callback is an inline arrow at the call site, so depending on it directly
  // would re-report on every render of the parent.
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

  useEffect(() => {
    if (error) {
      onErrorRef.current?.(error)
    }
  }, [error])

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-5 w-5 text-accent-fg" />
          <CardTitle>Work Instructions</CardTitle>
        </div>
        <CardDescription>
          Work instructions associated with this part
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-fg-muted text-center py-8">
            Loading work instructions...
          </p>
        ) : workInstructions.length === 0 ? (
          <div className="text-center py-8">
            <ClipboardCheck className="h-12 w-12 mx-auto mb-3 text-fg-subtle" />
            <p className="text-fg-muted">
              No work instructions attached to this part.
            </p>
            <p className="text-sm text-fg-subtle mt-1">
              Work instructions can be attached from the Work Instructions
              module.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {workInstructions.map((wi) => (
              <div
                key={wi.attachmentId}
                className="flex items-center justify-between p-4 bg-surface-muted rounded-lg border border-border"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link
                      to="/work-instructions/$id"
                      params={{ id: wi.id }}
                      className="font-medium text-accent-fg hover:text-accent-fg hover:underline"
                    >
                      {wi.itemNumber}
                    </Link>
                    <Badge variant="secondary" className="text-xs">
                      Rev {wi.revision}
                    </Badge>
                    <StateBadge itemType="WorkInstruction" state={wi.state} />
                    {wi.difficulty && (
                      <Badge
                        variant={difficultyColors[wi.difficulty] || 'default'}
                      >
                        {wi.difficulty}
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-fg-secondary mt-1">
                    {wi.name || 'Untitled Work Instruction'}
                  </p>
                  {(wi.estimatedTime || wi.description) && (
                    <div className="flex items-center gap-4 mt-2 text-xs text-fg-muted">
                      {wi.estimatedTime && (
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatTime(wi.estimatedTime)}
                        </span>
                      )}
                      {wi.description && (
                        <span className="truncate max-w-md">
                          {wi.description}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 ml-4">
                  <Link
                    to="/work-instructions/$id/present"
                    params={{ id: wi.id }}
                  >
                    <Button variant="outline" size="sm">
                      <PlayCircle className="h-4 w-4 mr-2" />
                      Present
                    </Button>
                  </Link>
                  <Link to="/work-instructions/$id" params={{ id: wi.id }}>
                    <Button variant="ghost" size="sm">
                      View
                    </Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
