// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronDown, Clock, GitBranch, Tag } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { versionContextSelector_i18n_namespace } from './VersionContextSelector.i18n'
import type { VersionContext } from '@/hooks/useVersionContext'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import { Badge } from '@/components/ui'
import {
  designBranchesQuery,
  designTagsQuery,
  itemAvailableContextsQuery,
} from '@/query'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface Branch {
  id: string
  name: string
  branchType: 'main' | 'eco' | 'workspace' | 'release'
  isArchived: boolean
  isLocked: boolean
  changeOrderItemId?: string
  ownerId?: string
  exists?: boolean // Used when filtering by item
}

interface Tag {
  id: string
  name: string
  tagType: string
  createdAt?: string
  exists?: boolean // Used when filtering by item
}

/** Shared empties, so "no data yet" is the same array on every render. */
const NO_BRANCHES: Array<Branch> = []
const NO_TAGS: Array<Tag> = []

interface VersionContextSelectorProps {
  designId: string
  value?: VersionContext
  onChange: (context: VersionContext) => void
  disabled?: boolean
  className?: string
  showLabel?: boolean
  /** If set, only show branches/tags where this item exists */
  itemId?: string
  /** Visual style variant - 'default' for form-style select, 'breadcrumb' for minimal text style */
  variant?: 'default' | 'breadcrumb'
}

export function VersionContextSelector({
  designId,
  value,
  onChange,
  disabled = false,
  className,
  showLabel = false,
  itemId,
  variant = 'default',
}: VersionContextSelectorProps) {
  const { t } = useTranslation(versionContextSelector_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // On an item detail page the picker offers only contexts where the item
  // exists; elsewhere it offers the design's branches and tags. Exactly one
  // of these pairs is enabled at a time.
  const { data: itemContexts, isFetching: loadingItemContexts } = useQuery(
    itemAvailableContextsQuery<Branch, Tag>(
      itemId ?? '',
      Boolean(designId) && Boolean(itemId),
    ),
  )
  const { data: designBranches = NO_BRANCHES, isFetching: loadingBranches } =
    useQuery({
      ...designBranchesQuery<Branch>(designId),
      enabled: Boolean(designId) && !itemId,
    })
  const { data: designTags = NO_TAGS, isFetching: loadingTags } = useQuery({
    ...designTagsQuery<Tag>(designId),
    enabled: Boolean(designId) && !itemId,
  })

  // Memoised because the auto-select effect below depends on these, and it
  // navigates. A fresh `.filter()` result (or a fresh `[]` default) on every
  // render makes that effect run after every commit, so a moment where the
  // URL's context is not in the list becomes a navigate-per-render rather
  // than a single correction.
  const branches = useMemo(
    () =>
      itemId
        ? (itemContexts?.branches ?? NO_BRANCHES).filter(
            (b) => b.exists !== false,
          )
        : designBranches,
    [itemId, itemContexts, designBranches],
  )
  const tags = useMemo(
    () =>
      itemId
        ? (itemContexts?.tags ?? NO_TAGS).filter((tag) => tag.exists !== false)
        : designTags,
    [itemId, itemContexts, designTags],
  )
  const loading = designId
    ? itemId
      ? loadingItemContexts
      : loadingBranches || loadingTags
    : false

  // Auto-select a valid context when current selection is unavailable
  // This is separate from the fetch effect to properly react to value/branches changes
  useEffect(() => {
    // Only auto-select for item detail pages (when itemId is provided)
    // and when we have branches loaded (not in loading state)
    if (!itemId || loading || branches.length === 0) {
      return
    }

    const mainBranch = branches.find((b) => b.branchType === 'main')
    const isCurrentValid =
      (value?.type === 'main' && mainBranch) ||
      (value?.type === 'branch' &&
        branches.some((b) => b.id === value.branchId)) ||
      (value?.type === 'tag' && tags.some((tag) => tag.id === value.tagId))

    if (!isCurrentValid) {
      // Auto-select first available branch (prefer ECO, then workspace, then main)
      const changeOrderBranch = branches.find(
        (b) => b.branchType === BRANCH_TYPES.changeOrder && !b.isArchived,
      )
      const workspaceBranch = branches.find(
        (b) => b.branchType === 'workspace' && !b.isArchived,
      )
      const firstBranch =
        changeOrderBranch || workspaceBranch || mainBranch || branches[0]

      if (!firstBranch) return

      if (firstBranch.branchType === 'main') {
        onChange({ type: 'main' })
      } else {
        onChange({
          type: 'branch',
          branchId: firstBranch.id,
          branchName: firstBranch.name,
        })
      }
    }
  }, [itemId, loading, branches, tags, value, onChange])

  // Group branches by type
  const mainBranch = branches.find((b) => b.branchType === 'main')
  const changeOrderBranches = branches.filter(
    (b) => b.branchType === BRANCH_TYPES.changeOrder && !b.isArchived,
  )
  const workspaceBranches = branches.filter(
    (b) => b.branchType === 'workspace' && !b.isArchived,
  )
  const releaseBranches = branches.filter(
    (b) => b.branchType === 'release' && !b.isArchived,
  )

  // Convert current value to select value
  const selectValue =
    value?.type === 'main'
      ? 'main'
      : value?.type === 'branch'
        ? `branch:${value.branchId}`
        : value?.type === 'tag'
          ? `tag:${value.tagId}`
          : value?.type === 'commit'
            ? `commit:${value.commitId}`
            : 'main'

  // Handle selection change
  const handleChange = (newValue: string) => {
    if (newValue === 'main') {
      onChange({ type: 'main' })
    } else if (newValue.startsWith('branch:')) {
      const branchId = newValue.replace('branch:', '')
      const branch = branches.find((b) => b.id === branchId)
      onChange({
        type: 'branch',
        branchId,
        branchName: branch?.name,
      })
    } else if (newValue.startsWith('tag:')) {
      const tagId = newValue.replace('tag:', '')
      const tag = tags.find((item) => item.id === tagId)
      onChange({
        type: 'tag',
        tagId,
        tagName: tag?.name,
      })
    }
  }

  // Get display label for current value
  const getDisplayLabel = () => {
    if (value?.type === 'main') return t('main')
    if (value?.type === 'branch') {
      const branch = branches.find((b) => b.id === value.branchId)
      return branch?.name || tc('branch')
    }
    if (value?.type === 'tag') {
      const tag = tags.find((item) => item.id === value.tagId)
      return tag?.name || t('tagFallback')
    }
    if (value?.type === 'commit') {
      return t('commitWithId', { id: value.commitId?.slice(0, 8) ?? '' })
    }
    return t('main')
  }

  // Get icon for branch type
  const getBranchIcon = (branchType: string) => {
    switch (branchType) {
      case 'eco':
        return (
          <Badge variant="outline" className="text-xs mr-2">
            ECO
          </Badge>
        )
      case 'workspace':
        return (
          <Badge variant="secondary" className="text-xs mr-2">
            WS
          </Badge>
        )
      case 'release':
        return (
          <Badge variant="default" className="text-xs mr-2">
            REL
          </Badge>
        )
      default:
        return null
    }
  }

  // Handle selection for breadcrumb variant
  const handleBreadcrumbSelect = (
    type: 'main' | 'branch' | 'tag',
    id?: string,
  ) => {
    if (type === 'main') {
      onChange({ type: 'main' })
    } else if (type === 'branch' && id) {
      const branch = branches.find((b) => b.id === id)
      onChange({ type: 'branch', branchId: id, branchName: branch?.name })
    } else if (type === 'tag' && id) {
      const tag = tags.find((item) => item.id === id)
      onChange({ type: 'tag', tagId: id, tagName: tag?.name })
    }
  }

  if (loading) {
    if (variant === 'breadcrumb') {
      return (
        <div className={`flex items-center gap-1 ${className || ''}`}>
          <div className="h-4 w-16 animate-pulse bg-surface-strong rounded" />
        </div>
      )
    }
    return (
      <div className={`flex items-center gap-2 ${className || ''}`}>
        {showLabel && (
          <span className="text-sm text-fg-muted">{tc('versionLabel')}</span>
        )}
        <div className="h-9 w-48 animate-pulse bg-surface-strong rounded-md" />
      </div>
    )
  }

  // Breadcrumb variant - minimal text style matching program/design dropdowns
  if (variant === 'breadcrumb') {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          className="flex items-center gap-1 text-fg-secondary hover:text-fg transition-colors outline-none"
          disabled={disabled}
        >
          <GitBranch className="h-4 w-4" />
          <span className="font-medium text-fg">{getDisplayLabel()}</span>
          <ChevronDown className="h-4 w-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-64 max-h-80 overflow-y-auto"
        >
          {/* Main branch */}
          {mainBranch && (
            <>
              <DropdownMenuLabel className="text-xs text-fg-muted">
                {tc('mainBranch')}
              </DropdownMenuLabel>
              <DropdownMenuItem
                onClick={() => handleBreadcrumbSelect('main')}
                className="cursor-pointer"
              >
                <Check className="h-4 w-4 text-success-fg mr-2" />
                <span>{t('main')}</span>
              </DropdownMenuItem>
            </>
          )}

          {/* ECO branches */}
          {changeOrderBranches.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-fg-muted">
                {tc('changeOrders')}
              </DropdownMenuLabel>
              {changeOrderBranches.map((branch) => (
                <DropdownMenuItem
                  key={branch.id}
                  onClick={() => handleBreadcrumbSelect('branch', branch.id)}
                  className="cursor-pointer"
                >
                  {getBranchIcon(branch.branchType)}
                  <span>{branch.name}</span>
                  {branch.isLocked && (
                    <Badge variant="outline" className="text-xs ml-2">
                      {tc('locked')}
                    </Badge>
                  )}
                </DropdownMenuItem>
              ))}
            </>
          )}

          {/* Workspace branches */}
          {workspaceBranches.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-fg-muted">
                {tc('workspaces')}
              </DropdownMenuLabel>
              {workspaceBranches.map((branch) => (
                <DropdownMenuItem
                  key={branch.id}
                  onClick={() => handleBreadcrumbSelect('branch', branch.id)}
                  className="cursor-pointer"
                >
                  {getBranchIcon(branch.branchType)}
                  <span>{branch.name}</span>
                </DropdownMenuItem>
              ))}
            </>
          )}

          {/* Release branches */}
          {releaseBranches.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-fg-muted">
                {tc('releaseBranches')}
              </DropdownMenuLabel>
              {releaseBranches.map((branch) => (
                <DropdownMenuItem
                  key={branch.id}
                  onClick={() => handleBreadcrumbSelect('branch', branch.id)}
                  className="cursor-pointer"
                >
                  {getBranchIcon(branch.branchType)}
                  <span>{branch.name}</span>
                </DropdownMenuItem>
              ))}
            </>
          )}

          {/* Tags */}
          {tags.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-fg-muted">
                {tc('baselinesTags')}
              </DropdownMenuLabel>
              {tags.map((tag) => (
                <DropdownMenuItem
                  key={tag.id}
                  onClick={() => handleBreadcrumbSelect('tag', tag.id)}
                  className="cursor-pointer"
                >
                  <Tag className="h-4 w-4 text-accent-fg mr-2" />
                  <span>{tag.name}</span>
                </DropdownMenuItem>
              ))}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  // Default variant - form-style select
  return (
    <div className={`flex items-center gap-2 ${className || ''}`}>
      {showLabel && (
        <span className="text-sm text-fg-muted">{tc('versionLabel')}</span>
      )}
      <Select
        value={selectValue}
        onValueChange={handleChange}
        disabled={disabled}
      >
        <SelectTrigger aria-label={tc('version')} className="w-56">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-fg-muted" />
            <SelectValue>{getDisplayLabel()}</SelectValue>
          </div>
        </SelectTrigger>
        <SelectContent>
          {/* Main branch */}
          <SelectGroup>
            <SelectLabel className="flex items-center gap-2">
              <Check className="h-3 w-3" />
              {tc('mainBranch')}
            </SelectLabel>
            {mainBranch && (
              <SelectItem value="main">
                <div className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-success-fg" />
                  <span>{t('main')}</span>
                </div>
              </SelectItem>
            )}
          </SelectGroup>

          {/* ECO branches */}
          {changeOrderBranches.length > 0 && (
            <SelectGroup>
              <SelectLabel className="flex items-center gap-2">
                <GitBranch className="h-3 w-3" />
                {tc('changeOrders')}
              </SelectLabel>
              {changeOrderBranches.map((branch) => (
                <SelectItem key={branch.id} value={`branch:${branch.id}`}>
                  <div className="flex items-center gap-2">
                    {getBranchIcon(branch.branchType)}
                    <span>{branch.name}</span>
                    {branch.isLocked && (
                      <Badge variant="outline" className="text-xs ml-2">
                        {tc('locked')}
                      </Badge>
                    )}
                  </div>
                </SelectItem>
              ))}
            </SelectGroup>
          )}

          {/* Workspace branches */}
          {workspaceBranches.length > 0 && (
            <SelectGroup>
              <SelectLabel className="flex items-center gap-2">
                <Clock className="h-3 w-3" />
                {tc('workspaces')}
              </SelectLabel>
              {workspaceBranches.map((branch) => (
                <SelectItem key={branch.id} value={`branch:${branch.id}`}>
                  <div className="flex items-center gap-2">
                    {getBranchIcon(branch.branchType)}
                    <span>{branch.name}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectGroup>
          )}

          {/* Release branches */}
          {releaseBranches.length > 0 && (
            <SelectGroup>
              <SelectLabel className="flex items-center gap-2">
                <GitBranch className="h-3 w-3" />
                {tc('releaseBranches')}
              </SelectLabel>
              {releaseBranches.map((branch) => (
                <SelectItem key={branch.id} value={`branch:${branch.id}`}>
                  <div className="flex items-center gap-2">
                    {getBranchIcon(branch.branchType)}
                    <span>{branch.name}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectGroup>
          )}

          {/* Tags */}
          {tags.length > 0 && (
            <SelectGroup>
              <SelectLabel className="flex items-center gap-2">
                <Tag className="h-3 w-3" />
                {tc('baselinesTags')}
              </SelectLabel>
              {tags.map((tag) => (
                <SelectItem key={tag.id} value={`tag:${tag.id}`}>
                  <div className="flex items-center gap-2">
                    <Tag className="h-4 w-4 text-accent-fg" />
                    <span>{tag.name}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectGroup>
          )}
        </SelectContent>
      </Select>
    </div>
  )
}
