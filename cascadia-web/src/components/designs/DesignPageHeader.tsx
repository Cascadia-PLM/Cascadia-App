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
import { QuickJumpPills } from './QuickJumpPills'
import type { VersionContext } from '@/hooks/useVersionContext'
import type { Design } from '@cascadia/commons/types/design'
import type { Program } from '@cascadia/commons/types/program'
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
        return 'Main'
      case 'branch':
        return versionContext.branchName || 'Branch'
      case 'tag':
        return versionContext.tagName || 'Tag'
      case 'commit':
        return `Commit ${versionContext.commitId?.slice(0, 8)}`
      default:
        return 'Main'
    }
  }

  const canClone = Boolean(onClone) && design.designType === 'Engineering'
  const canArchive = Boolean(onArchive) && design.designType !== 'Library'

  return (
    <div className="space-y-3">
      <DetailHeader
        back={
          <Link to="/designs">
            <Button variant="outline" size="icon" aria-label="Back to designs">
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
              {design.designType}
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
                title="The configuration this Manufacturing design was resolved with"
              >
                Configuration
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
              Cancel
            </Button>
            <Button onClick={onSave} disabled={isSaving}>
              <Save className="h-4 w-4 mr-2" />
              {isSaving ? 'Saving...' : 'Save'}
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
                Edit
              </Button>
            )}
            {(canClone || canArchive) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="More actions"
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
                      Clone
                    </DropdownMenuItem>
                  )}
                  {canArchive && (
                    <DropdownMenuItem
                      onClick={onArchive}
                      disabled={isHistoricalView}
                    >
                      <Archive className="mr-2 h-4 w-4" />
                      Archive
                    </DropdownMenuItem>
                  )}
                  {isHistoricalView && (
                    <p className="max-w-56 px-2 pb-1.5 text-xs text-fg-muted">
                      Not available while viewing a past version.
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
