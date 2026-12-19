// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { memo } from 'react'
import { Link } from '@tanstack/react-router'
import { Box } from 'lucide-react'
import type { NodeProps } from '@xyflow/react'

export interface DesignHeaderNodeData {
  designId: string
  designCode: string
  designName: string
  width: number
}

/**
 * ReactFlow node component for design column headers.
 * Rendered as a node so it pans/zooms with the graph.
 */
export const DesignHeaderNode = memo(function DesignHeaderNode({
  data,
}: NodeProps) {
  const { designId, designCode, designName, width } =
    data as unknown as DesignHeaderNodeData

  return (
    <div
      className="flex flex-col items-center justify-center p-3 bg-surface/95 backdrop-blur-sm rounded-lg border border-border-strong shadow-sm"
      style={{ width, minWidth: 200 }}
    >
      <Link
        to="/designs/$id"
        params={{ id: designId }}
        className="flex items-center gap-2 hover:text-accent-fg transition-colors"
      >
        <Box className="h-5 w-5 text-accent-fg" />
        <span className="font-bold text-base text-fg">{designCode}</span>
      </Link>
      <span className="text-sm text-fg-muted truncate max-w-full mt-1">
        {designName}
      </span>
    </div>
  )
})
