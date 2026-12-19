// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { Box } from 'lucide-react'
import type { ProgramGraphDesign } from '@cascadia/commons/versioning/graph-types'

interface DesignColumnHeaderProps {
  design: ProgramGraphDesign
  /** Left position in pixels */
  x: number
  /** Width of the column in pixels */
  width: number
}

/**
 * Header component displayed above each design column in the program history graph.
 * Shows the design code (linked to design page), name, and a badge.
 */
export function DesignColumnHeader({
  design,
  x,
  width,
}: DesignColumnHeaderProps) {
  return (
    <div
      className="absolute top-0 flex flex-col items-center justify-center p-2 bg-surface/80 backdrop-blur-sm border-b border-border-strong z-10"
      style={{
        left: x,
        width,
        height: 60,
      }}
    >
      <Link
        to="/designs/$id"
        params={{ id: design.id }}
        className="flex items-center gap-2 hover:text-accent-fg transition-colors"
      >
        <Box className="h-4 w-4 text-fg-subtle" />
        <span className="font-semibold text-sm text-fg">{design.code}</span>
      </Link>
      <span className="text-xs text-fg-muted truncate max-w-full">
        {design.name}
      </span>
    </div>
  )
}

interface DesignColumnHeadersProps {
  designs: Array<ProgramGraphDesign>
  columnWidth: number
  columnGap: number
}

/**
 * Renders headers for all design columns in the program history graph.
 */
export function DesignColumnHeaders({
  designs,
  columnWidth,
  columnGap,
}: DesignColumnHeadersProps) {
  return (
    <>
      {designs.map((design, index) => (
        <DesignColumnHeader
          key={design.id}
          design={design}
          x={index * (columnWidth + columnGap)}
          width={columnWidth}
        />
      ))}
    </>
  )
}
