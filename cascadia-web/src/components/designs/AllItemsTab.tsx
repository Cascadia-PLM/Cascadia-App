// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC


import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Loader2, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { allItemsTab_i18n_namespace } from './AllItemsTab.i18n'
import type { VersionContext } from '@/hooks/useVersionContext'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from '@/components/ui'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { designItemsQuery } from '@/query'
import { ItemLink } from '@/components/items/ItemLink'
import { StateBadge } from '@/components/items/StateBadge'

interface AllItemsTabProps {
  designId: string
  versionContext: VersionContext
  isHistoricalView: boolean
  onCreateItem?: () => void
}

export function AllItemsTab({
  designId,
  versionContext,
  isHistoricalView,
  onCreateItem,
}: AllItemsTabProps) {
  const { t } = useTranslation(allItemsTab_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [stateFilter, setStateFilter] = useState<string>('all')

  const {
    data: items = [],
    isPending: loading,
    error: loadError,
  } = useQuery(
    designItemsQuery(designId, {
      branch: versionContext.branchId,
      tag: versionContext.tagId,
      commit: versionContext.commitId,
    }),
  )
  const error = loadError ? t('errorLoading') : null

  // Filter items
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      // Search filter
      if (search) {
        const searchLower = search.toLowerCase()
        const matchesSearch =
          item.itemNumber.toLowerCase().includes(searchLower) ||
          item.name.toLowerCase().includes(searchLower)
        if (!matchesSearch) return false
      }

      // Type filter
      if (typeFilter !== 'all' && item.itemType !== typeFilter) {
        return false
      }

      // State filter
      if (stateFilter !== 'all' && item.state !== stateFilter) {
        return false
      }

      return true
    })
  }, [items, search, typeFilter, stateFilter])

  // Get unique types and states for filters
  const itemTypes = useMemo(() => {
    const types = new Set(items.map((i) => i.itemType))
    return Array.from(types).sort()
  }, [items])

  const itemStates = useMemo(() => {
    const states = new Set(items.map((i) => i.state))
    return Array.from(states).sort()
  }, [items])

  // Get item type badge variant
  const getTypeBadgeVariant = (itemType: string) => {
    switch (itemType) {
      case 'Part':
        return 'default' as const
      case 'Document':
        return 'secondary' as const
      case 'Requirement':
        return 'outline' as const
      default:
        return 'default' as const
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-fg-subtle" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Input
            placeholder={t('searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-64"
          />
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger aria-label={tc('type')} className="w-40">
              <SelectValue placeholder={tc('type')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tc('allTypes')}</SelectItem>
              {itemTypes.map((type) => (
                <SelectItem key={type} value={type}>
                  {type}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={stateFilter} onValueChange={setStateFilter}>
            <SelectTrigger aria-label={t('state')} className="w-40">
              <SelectValue placeholder={t('state')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('allStates')}</SelectItem>
              {itemStates.map((state) => (
                <SelectItem key={state} value={state}>
                  {state}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {onCreateItem && (
          <Button onClick={onCreateItem} disabled={isHistoricalView}>
            <Plus className="h-4 w-4 mr-2" />
            {t('newItem')}
          </Button>
        )}
      </div>

      {/* Error message */}
      {error && (
        <Card className="border-warning-border bg-warning-soft">
          <CardContent className="py-4">
            <p className="text-warning-fg">{error}</p>
            <p className="text-sm text-warning-fg mt-1">{t('errorHint')}</p>
          </CardContent>
        </Card>
      )}

      {/* Items List */}
      <Card>
        <CardHeader>
          <CardTitle>{t('allItems')}</CardTitle>
          <CardDescription>
            {t('itemsShown', {
              shown: filteredItems.length,
              total: items.length,
            })}
            {isHistoricalView && (
              <span className="text-warning-fg ml-2">{t('historical')}</span>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {filteredItems.length > 0 ? (
            <div className="border rounded-lg divide-y border-border divide-border">
              {/* Header */}
              <div className="flex items-center gap-4 py-2 px-4 bg-surface-muted text-sm font-medium text-fg-muted">
                <div className="w-24">{t('number')}</div>
                <div className="w-20">{tc('type')}</div>
                <div className="flex-1">{tc('name')}</div>
                <div className="w-16 text-center">{t('rev')}</div>
                <div className="w-24 text-center">{t('state')}</div>
                <div className="w-32">{t('modified')}</div>
                <div className="w-20"></div>
              </div>

              {/* Rows */}
              {filteredItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-4 py-3 px-4 hover:bg-surface-muted"
                >
                  <div className="w-24 font-medium text-fg">
                    {item.itemNumber}
                  </div>
                  <div className="w-20">
                    <Badge
                      variant={getTypeBadgeVariant(item.itemType)}
                      className="text-xs"
                    >
                      {item.itemType}
                    </Badge>
                  </div>
                  <div className="flex-1 text-fg-secondary truncate">
                    {item.name}
                  </div>
                  <div className="w-16 text-center text-sm text-fg-muted">
                    {item.revision}
                  </div>
                  <div className="w-24 text-center">
                    <StateBadge
                      itemType={item.itemType}
                      state={item.state}
                      className="text-xs"
                    />
                  </div>
                  <div className="w-32 text-sm text-fg-muted">
                    {item.modifiedAt
                      ? new Date(item.modifiedAt).toLocaleDateString()
                      : '-'}
                  </div>
                  <div className="w-20">
                    <ItemLink itemType={item.itemType} itemId={item.id}>
                      <Button aria-label={tc('open')} variant="ghost" size="sm">
                        <ExternalLink className="h-3 w-3" />
                      </Button>
                    </ItemLink>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            !error && (
              <div className="text-center py-8 text-fg-muted">
                {items.length === 0 ? t('noItems') : t('noMatches')}
              </div>
            )
          )}
        </CardContent>
      </Card>
    </div>
  )
}
