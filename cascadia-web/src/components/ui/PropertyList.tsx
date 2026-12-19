// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Children, isValidElement } from 'react'
import { cn } from '@/utils'

/**
 * A bordered panel of label and value rows: the fields of an item that are
 * always relevant, read at a glance beside the page's main content. It is
 * read-only. Editing happens in the page's form, not here.
 */
export function PropertiesPanel({
  title = 'Properties',
  children,
  className,
}: {
  title?: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        'overflow-hidden rounded-md border border-border-strong bg-surface',
        className,
      )}
    >
      <h2 className="border-b border-border-strong bg-surface-muted px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
        {title}
      </h2>
      {children}
    </section>
  )
}

export interface PropertyProps {
  label: string
  /**
   * The value. `null`, `undefined` and `''` mean the field is not set: the
   * row is left out and its label is listed under "Not set" instead.
   */
  children?: React.ReactNode
  /** Identifiers and other values read character by character. */
  mono?: boolean
}

/** One row of a `PropertyList`. Renders nothing on its own. */
export function Property(_props: PropertyProps) {
  return null
}

function isSet(value: React.ReactNode): boolean {
  return value !== null && value !== undefined && value !== ''
}

/**
 * The rows of a `PropertiesPanel`. Takes `<Property>` children, shows the ones
 * that have a value, and names the rest on one "Not set" line, so empty fields
 * do not push the filled ones down the page.
 */
export function PropertyList({ children }: { children: React.ReactNode }) {
  const rows = Children.toArray(children).flatMap((child) =>
    isValidElement<PropertyProps>(child) ? [child.props] : [],
  )
  const set = rows.filter((row) => isSet(row.children))
  const unset = rows.filter((row) => !isSet(row.children))

  return (
    <dl className="divide-y divide-border text-[13px]">
      {set.map((row) => (
        <div
          key={row.label}
          className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 px-3 py-1.5"
        >
          <dt className="text-fg-muted">{row.label}</dt>
          <dd
            className={cn(
              'min-w-0 break-words text-fg',
              row.mono && 'font-mono text-xs leading-5',
            )}
          >
            {row.children}
          </dd>
        </div>
      ))}
      {unset.length > 0 && (
        <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 px-3 py-1.5">
          <dt className="text-fg-subtle">Not set ({unset.length})</dt>
          <dd className="min-w-0 text-fg-subtle">
            {unset.map((row) => row.label).join(', ')}
          </dd>
        </div>
      )}
    </dl>
  )
}
