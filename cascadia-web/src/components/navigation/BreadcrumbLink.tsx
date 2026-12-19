// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import type { BreadcrumbLinkProps } from './breadcrumb-types'

/**
 * BreadcrumbLink - A single breadcrumb segment with optional chevron separator.
 */
export function BreadcrumbLink({
  to,
  params,
  label,
  showChevron = false,
}: BreadcrumbLinkProps) {
  return (
    <>
      <Link
        to={to}
        params={params}
        className="text-fg-secondary hover:text-fg transition-colors"
      >
        {label}
      </Link>
      {showChevron && <ChevronRight className="h-4 w-4 text-fg-subtle" />}
    </>
  )
}
