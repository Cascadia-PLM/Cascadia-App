// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BadgeCheck } from 'lucide-react'
import type { PhysicalPartEvidenceLink } from '@/query/requirements-queries'
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from '@/components/ui'
import { apiFetch } from '@/api/client'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { itemTextSearchQuery, useInvalidateResources } from '@/query'
import { physicalPartEvidenceQuery } from '@/query/requirements-queries'

interface RequirementSuggestion {
  id: string
  itemNumber: string
  name?: string | null
}

/**
 * The physical part page's evidence card: which requirements this instance's
 * certifications are asserted to satisfy. Registered into core's
 * `physical-part-sections` slot.
 */
export function EvidenceCard({ physicalPartId }: { physicalPartId: string }) {
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const [query, setQuery] = useState('')
  const [note, setNote] = useState('')

  const { data } = useQuery(physicalPartEvidenceQuery(physicalPartId))

  // Requirement typeahead. The debounced term is part of the key, so typing
  // costs one request per pause and re-typing a term resolves from cache.
  const debouncedQuery = useDebouncedValue(query.trim(), 250)
  const { data: suggestions = [] } = useQuery(
    itemTextSearchQuery<RequirementSuggestion>(
      { q: debouncedQuery, types: ['Requirement'], limit: 8 },
      debouncedQuery.length >= 2,
    ),
  )

  const handleAdd = async (requirement: RequirementSuggestion) => {
    try {
      await apiFetch(`/api/v1/physical-parts/${physicalPartId}/evidence`, {
        method: 'POST',
        body: JSON.stringify({
          requirementId: requirement.id,
          note: note.trim() || undefined,
        }),
      })
      showSuccess('Evidence linked', `${requirement.itemNumber} evidenced`)
      setQuery('')
      setNote('')
      await invalidate('physical-parts')
    } catch (error) {
      handleError(error)
    }
  }

  const handleRemove = async (link: PhysicalPartEvidenceLink) => {
    try {
      await apiFetch(
        `/api/v1/physical-parts/${physicalPartId}/evidence/${link.edgeId}`,
        { method: 'DELETE' },
      )
      await invalidate('physical-parts')
    } catch (error) {
      handleError(error)
    }
  }

  const links = data ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BadgeCheck className="h-4 w-4" />
          Requirement Evidence
        </CardTitle>
        <CardDescription>
          Assert which requirements this instance&rsquo;s certifications satisfy
          — these assertions drive the work order qualification rollup
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search requirement to evidence…"
            />
            {suggestions.length > 0 && (
              <div className="absolute z-10 mt-1 w-full rounded-md border border-slate-300 bg-white shadow-md dark:border-slate-700 dark:bg-slate-950">
                {suggestions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
                    onClick={() => handleAdd(s)}
                  >
                    <span className="font-medium">{s.itemNumber}</span>
                    {s.name && (
                      <span className="ml-2 text-slate-500 dark:text-slate-400">
                        {s.name}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (e.g. 'mill cert §1.2.3')"
            className="max-w-xs"
          />
        </div>

        {links.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No requirement evidence asserted yet.
          </p>
        ) : (
          <ul className="space-y-1">
            {links.map((link) => (
              <li
                key={link.edgeId}
                className="flex items-center justify-between rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700"
              >
                <div>
                  <span className="font-medium">{link.requirementNumber}</span>
                  {link.requirementName && (
                    <span className="ml-2 text-slate-500 dark:text-slate-400">
                      {link.requirementName}
                    </span>
                  )}
                  {link.note && (
                    <span className="ml-2 italic text-slate-500 dark:text-slate-400">
                      — {link.note}
                    </span>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleRemove(link)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
