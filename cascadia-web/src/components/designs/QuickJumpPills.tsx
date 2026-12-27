// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Plus, Tag } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { quickJumpPills_i18n_namespace } from './QuickJumpPills.i18n'
import { Button } from '@/components/ui'
import { cn } from '@/utils'

interface TagItem {
  id: string
  name: string
  tagType: string
  description?: string
  createdAt: string
}

interface QuickJumpPillsProps {
  tags: Array<TagItem>
  currentTagId?: string
  onTagClick: (tagId: string, tagName: string) => void
  onCreateTag?: () => void
  maxVisible?: number
  className?: string
}

export function QuickJumpPills({
  tags,
  currentTagId,
  onTagClick,
  onCreateTag,
  maxVisible = 5,
  className,
}: QuickJumpPillsProps) {
  const { t } = useTranslation(quickJumpPills_i18n_namespace)
  // Sort by creation date (newest first) and take the most recent
  const recentTags = [...tags]
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
    .slice(0, maxVisible)

  if (recentTags.length === 0 && !onCreateTag) {
    return null
  }

  return (
    <div className={cn('flex items-center gap-2', className)}>
      <span className="text-sm text-fg-muted mr-1">{t('quickJump')}</span>

      {recentTags.map((tag) => (
        <button
          key={tag.id}
          onClick={() => onTagClick(tag.id, tag.name)}
          className={cn(
            'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-colors',
            'border hover:border-accent hover:text-accent-fg',
            currentTagId === tag.id
              ? 'bg-accent-soft border-accent text-accent-fg'
              : 'bg-surface border-border-strong text-fg-secondary',
          )}
        >
          <Tag className="h-3 w-3" />
          {tag.name}
          {tag.description && (
            <span className="text-fg-subtle font-normal ml-1 hidden sm:inline">
              {tag.description.length > 20
                ? `${tag.description.slice(0, 20)}...`
                : tag.description}
            </span>
          )}
        </button>
      ))}

      {onCreateTag && (
        <Button
          variant="outline"
          size="sm"
          onClick={onCreateTag}
          className="rounded-full"
        >
          <Plus className="h-3 w-3 mr-1" />
          {t('createTag')}
        </Button>
      )}
    </div>
  )
}
