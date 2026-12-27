// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ResizeHandle - Draggable handle for resizing panels
 *
 * Place on the edge of a panel to allow drag-to-resize.
 */

import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { resizeHandle_i18n_namespace } from './ResizeHandle.i18n'
import { cn } from '@/utils'

interface ResizeHandleProps {
  /** Which side of the panel the handle is on */
  side: 'left' | 'right'
  /** Callback when width changes during drag */
  onResize: (width: number) => void
  /** Minimum width in pixels */
  minWidth?: number
  /** Maximum width in pixels */
  maxWidth?: number
  /** Current width for calculating delta */
  currentWidth: number
}

/** Pixels per arrow-key press. */
const KEYBOARD_STEP = 16

export function ResizeHandle({
  side,
  onResize,
  minWidth = 200,
  maxWidth = 600,
  currentWidth,
}: ResizeHandleProps) {
  const { t } = useTranslation(resizeHandle_i18n_namespace)
  const [isDragging, setIsDragging] = useState(false)
  const [startX, setStartX] = useState(0)
  const [startWidth, setStartWidth] = useState(currentWidth)

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      setIsDragging(true)
      setStartX(e.clientX)
      setStartWidth(currentWidth)
    },
    [currentWidth],
  )

  useEffect(() => {
    if (!isDragging) return

    const handleMouseMove = (e: MouseEvent) => {
      const delta = e.clientX - startX
      // For left side handle, moving left increases width (negative delta = larger)
      // For right side handle, moving right increases width (positive delta = larger)
      const newWidth = side === 'left' ? startWidth - delta : startWidth + delta

      const clampedWidth = Math.min(maxWidth, Math.max(minWidth, newWidth))
      onResize(clampedWidth)
    }

    const handleMouseUp = () => {
      setIsDragging(false)
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)

    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
    }
  }, [isDragging, startX, startWidth, side, minWidth, maxWidth, onResize])

  // Set cursor style on body while dragging
  useEffect(() => {
    if (isDragging) {
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
    } else {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    return () => {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [isDragging])

  // Arrow keys move the edge the way a drag would: toward the panel shrinks
  // it, away grows it. Home and End jump to the limits.
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const grow = side === 'left' ? 'ArrowLeft' : 'ArrowRight'
    const shrink = side === 'left' ? 'ArrowRight' : 'ArrowLeft'
    let next: number | null = null
    if (e.key === grow) next = currentWidth + KEYBOARD_STEP
    else if (e.key === shrink) next = currentWidth - KEYBOARD_STEP
    else if (e.key === 'Home') next = minWidth
    else if (e.key === 'End') next = maxWidth
    if (next === null) return
    e.preventDefault()
    onResize(Math.min(maxWidth, Math.max(minWidth, next)))
  }

  return (
    <div
      onMouseDown={handleMouseDown}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      className={cn(
        'absolute top-0 bottom-0 w-1 cursor-col-resize z-50',
        'hover:bg-accent/50 transition-colors',
        'focus-visible:outline-none focus-visible:bg-accent',
        isDragging && 'bg-accent',
        side === 'left' ? 'left-0' : 'right-0',
      )}
      role="separator"
      aria-orientation="vertical"
      aria-label={t('resizePanel')}
      aria-valuenow={Math.round(currentWidth)}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuetext={t('resizeValue', {
        width: Math.round(currentWidth),
      })}
    />
  )
}
