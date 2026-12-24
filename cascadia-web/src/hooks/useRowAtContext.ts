// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect } from 'react'
import {
  trimPathRight,
  useLocation,
  useMatch,
  useNavigate,
} from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import type { VersionContext } from './useVersionContext'
import { itemResolvedAtContextQuery } from '@/query/options/items'

interface RowAtContextOptions {
  /** The version the page's route holds. */
  itemId: string | undefined
  context: VersionContext
  enabled: boolean
  /** Keep the page where it is for now, whatever the answer. */
  stay?: boolean
}

/**
 * An item as it stands at the version context a detail page shows, with the
 * page on the row that answers for it there.
 *
 * Every version is a row with an id of its own, and a branch has its own copy
 * of what it opened, so the route may hold another row than the context's. On
 * main and on a branch the page then goes on to the right one, so that the
 * route loader fetches it directly: relationships, the lock behind the Edit
 * button and what a save writes all go by the row the route holds. Tag and
 * commit contexts are read-only snapshots, displayed in place.
 *
 * An item the context does not have leaves the page where it is.
 */
export function useRowAtContext<T>({
  itemId,
  context,
  enabled,
  stay = false,
}: RowAtContextOptions) {
  const navigate = useNavigate()
  const from = useMatch({
    strict: false,
    select: (match): string => match.fullPath,
  })
  // A page stays up until the next one has loaded. A user who has chosen
  // another page by then is not called back to this one.
  const path = useMatch({ strict: false, select: (match) => match.pathname })
  const isStaying = useLocation({
    select: (location) => trimPathRight(location.pathname) === path,
  })
  const query = useQuery(
    itemResolvedAtContextQuery<T>(itemId ?? '', context, enabled),
  )
  const rowId = query.data?.resolvedItemId

  useEffect(() => {
    // An answer being asked again may name a row that is gone by now: the
    // branch's copy, after its checkout was cancelled.
    if (!enabled || stay || !isStaying || query.isFetching) return
    if (
      (context.type === 'branch' || context.type === 'main') &&
      rowId &&
      rowId !== itemId
    ) {
      // `replace`, because this is a correction of the id the user arrived
      // with, not a place they chose to be. Pushing it left Back pointing at
      // the URL that redirects here, so Back could not escape the page — and
      // made each correction a new history entry while the breadcrumb's own
      // auto-select was still settling the branch half of the same URL.
      void navigate({
        from,
        to: '.',
        params: { id: rowId },
        search: true,
        replace: true,
      })
    }
  }, [
    enabled,
    stay,
    isStaying,
    query.isFetching,
    context,
    rowId,
    itemId,
    from,
    navigate,
  ])

  return query
}

/**
 * Keeps a page that shows main on main's own row of the item.
 *
 * A link or a switch of the version context can leave it on the copy a branch
 * has of the item. It would show the branch's text as main's, and save what is
 * typed under main into the branch.
 *
 * Only such a copy is asked about. It carries its branch in its revision,
 * where an item that was never released has a bare `-`; any other row is
 * main's, and main shows it as it was opened.
 *
 * Answers whether the page may be about to leave, so that it offers no edit
 * of the copy meanwhile.
 */
export function useMainRowOfItem(
  item: { id?: string; designId?: string | null; revision?: string },
  context: VersionContext,
  options: { stay: boolean },
): boolean {
  const { data, isLoading } = useRowAtContext({
    itemId: item.id,
    context,
    enabled:
      context.type === 'main' &&
      Boolean(item.id && item.designId) &&
      /^-./.test(item.revision ?? ''),
    stay: options.stay,
  })
  const rowId = data?.resolvedItemId
  return isLoading || Boolean(rowId && rowId !== item.id)
}
