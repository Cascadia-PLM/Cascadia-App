// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import {
  Archive,
  ArrowLeft,
  Copy,
  Edit,
  MoreHorizontal,
  Save,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { QuickJumpPills } from './QuickJumpPills'
import { designPageHeader_i18n_namespace } from './DesignPageHeader.i18n'
import type { VersionContext } from '@/hooks/useVersionContext'
import type { Design } from '@cascadia/commons/types/design'
import type { Program } from '@cascadia/commons/types/program'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { DesignPhaseIndicator } from '@/components/versioning/DesignPhaseIndicator'
import { VersionContextSelector } from '@/components/versioning/VersionContextSelector'
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui'
import { DetailHeader } from '@/components/layout'
import { Slot } from '@/ui/slot-registry'

export interface Branch {
  id: string
  name: string
  branchType: string
  isArchived: boolean
  isLocked: boolean
  createdAt: string
}

export interface TagItem {
  id: string
  name: string
  tagType: string
  description?: string
  createdAt: string
}

interface DesignWithDetails extends Design {
  defaultBranch?: Branch | null
  program?: Program | null
}

export interface DesignPageHeaderProps {
  design: DesignWithDetails
  branches: Array<Branch>
  tags: Array<TagItem>
  versionContext: VersionContext
  onContextChange: (context: VersionContext) => void
  isHistoricalView: boolean
  isEditing?: boolean
  isSaving?: boolean
  onEdit?: () => void
  onSave?: () => void
  onCancelEdit?: () => void
  onArchive?: () => void
  onClone?: () => void
}

export function DesignPageHeader({
  design,
  tags,
  versionContext,
  onContextChange,
  isHistoricalView,
  isEditing,
  isSaving,
  onEdit,
  onSave,
  onCancelEdit,
  onArchive,
  onClone,
}: DesignPageHeaderProps) {
  const { t } = useTranslation(designPageHeader_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // Get context badge variant based on current view mode
  const getContextBadgeVariant = () => {
    switch (versionContext.type) {
      case 'main':
        return 'success' as const
      case 'branch':
        return 'warning' as const
      case 'tag':
        return 'secondary' as const
      case 'commit':
        return 'outline' as const
      default:
        return 'default' as const
    }
  }

  // Get context label for badge
  const getContextLabel = () => {
    switch (versionContext.type) {
      case 'main':
        return t('main')
      case 'branch':
        return versionContext.branchName || tc('branch')
      case 'tag':
        return versionContext.tagName || t('tag')
      case 'commit':
        return t('commit', { id: versionContext.commitId?.slice(0, 8) ?? '' })
      default:
        return t('main')
    }
  }

  const canClone = Boolean(onClone) && design.designType === 'Engineering'
  const canArchive = Boolean(onArchive) && design.designType !== 'Library'

  return (
    <div className="space-y-3">
      <DetailHeader
        back={
          <Link to="/designs">
            <Button
              variant="outline"
              size="icon"
              aria-label={t('backToDesigns')}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
        }
        title={<span className="font-mono">{design.code}</span>}
        badges={
          <>
            <Badge
              variant={
                design.designType === 'Library' ? 'secondary' : 'default'
              }
            >
              {design.designType === 'Engineering'
                ? tc('designTypeEngineering')
                : design.designType === 'Family'
                  ? tc('designFamily')
                  : design.designType === 'Library'
                    ? tc('designLibrary')
                    : design.designType}
            </Badge>
            <Badge variant={getContextBadgeVariant()}>
              {getContextLabel()}
            </Badge>
            <DesignPhaseIndicator designId={design.id} />
          </>
        }
        summary={
          <>
            {design.name}
            {design.configuration && (
              <span
                className="mt-0.5 block text-xs text-accent-fg"
                title={t('configurationTitle')}
              >
                {t('configuration')}
                {design.configuration.makeCode && (
                  <span className="font-mono ml-1">
                    {design.configuration.makeCode}
                  </span>
                )}
                :{' '}
                {Object.entries(design.configuration.selections)
                  .map(([family, value]) => `${family}=${value}`)
                  .join(', ')}
              </span>
            )}
          </>
        }
      >
        {/* Version Context Selector */}
        <VersionContextSelector
          designId={design.id}
          value={versionContext}
          onChange={onContextChange}
          disabled={false}
        />

        {isEditing ? (
          <>
            <Button
              variant="outline"
              onClick={onCancelEdit}
              disabled={isSaving}
            >
              <X className="h-4 w-4 mr-2" />
              {tc('cancel')}
            </Button>
            <Button onClick={onSave} disabled={isSaving}>
              <Save className="h-4 w-4 mr-2" />
              {isSaving ? tc('saving') : tc('save')}
            </Button>
          </>
        ) : (
          <>
            {/* Actions - disabled in historical view */}
            <Slot
              name="design-header-actions"
              props={{
                design: {
                  id: design.id,
                  code: design.code,
                  name: design.name,
                  designType: design.designType,
                },
                isHistoricalView,
              }}
            />
            {/* Edit is an outline button: a module's header action (release
                to manufacturing, say) is the primary one when present. */}
            {onEdit && (
              <Button
                variant="outline"
                onClick={onEdit}
                disabled={isHistoricalView}
              >
                <Edit className="h-4 w-4 mr-2" />
                {tc('edit')}
              </Button>
            )}
            {(canClone || canArchive) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={tc('moreActions')}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {canClone && (
                    <DropdownMenuItem
                      onClick={onClone}
                      disabled={isHistoricalView}
                    >
                      <Copy className="mr-2 h-4 w-4" />
                      {t('clone')}
                    </DropdownMenuItem>
                  )}
                  {canArchive && (
                    <DropdownMenuItem
                      onClick={onArchive}
                      disabled={isHistoricalView}
                    >
                      <Archive className="mr-2 h-4 w-4" />
                      {t('archive')}
                    </DropdownMenuItem>
                  )}
                  {isHistoricalView && (
                    <p className="max-w-56 px-2 pb-1.5 text-xs text-fg-muted">
                      {t('notAvailableHistorical')}
                    </p>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        )}
      </DetailHeader>

      {/* Quick Jump Pills for recent tags */}
      {tags.length > 0 && (
        <QuickJumpPills
          tags={tags}
          currentTagId={
            versionContext.type === 'tag' ? versionContext.tagId : undefined
          }
          onTagClick={(tagId, tagName) =>
            onContextChange({ type: 'tag', tagId, tagName })
          }
        />
      )}
    </div>
  )
}
