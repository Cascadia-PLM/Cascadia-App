// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, GitBranch } from 'lucide-react'
import { workspaceContextBanner_i18n_namespace } from './WorkspaceContextBanner.i18n'
import { Badge, Card } from '@/components/ui'
import { workspaceDetailQuery } from '@/query'

interface WorkspaceContextBannerProps {
  branchId: string
}

export function WorkspaceContextBanner({
  branchId,
}: WorkspaceContextBannerProps) {
  const { t } = useTranslation(workspaceContextBanner_i18n_namespace)
  // Shares the workspace detail cache entry with the workspace pages. A
  // branch that turns out not to be a workspace puts the query in an error
  // state, which renders as nothing — the banner is a probe, not a gate.
  const { data: workspace } = useQuery(workspaceDetailQuery(branchId))

  if (!workspace) {
    return null
  }

  const displayName = workspace.name.replace('workspace/', '')

  return (
    <Card className="border-accent bg-accent-soft">
      <div className="p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <GitBranch className="h-5 w-5 text-accent-fg" />
            <div>
              <div className="flex items-center gap-2">
                <span className="font-medium text-accent-fg">
                  {t('viewingInWorkspace')}
                </span>
                <Badge variant="secondary" className="text-xs">
                  {displayName}
                </Badge>
              </div>
              <p className="text-sm text-accent-fg mt-0.5">
                {t('workspaceNotice')}
              </p>
            </div>
          </div>
          <Link
            to="/designs/workspaces/$id"
            params={{ id: workspace.id }}
            className="flex items-center gap-1 text-sm font-medium text-accent-fg hover:text-accent-fg whitespace-nowrap"
          >
            {t('viewWorkspace')}
            <ExternalLink className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </Card>
  )
}
