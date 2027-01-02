// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { Maximize2, Minimize2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { fullscreenGraphWrapper_i18n_namespace } from './FullscreenGraphWrapper.i18n'
import { Button } from './Button'
import type { ReactNode } from 'react'
import { cn } from '@/utils'

interface FullscreenGraphWrapperProps {
  /** The graph content to render (both inline and fullscreen) */
  children: ReactNode
  /** Title shown in fullscreen header */
  title?: string
  /** Optional subtitle/description */
  subtitle?: string
  /** Height of the inline container (default: 600px) */
  inlineHeight?: string
  /** Additional controls to show in fullscreen header (e.g., refresh button, filters) */
  headerControls?: ReactNode
  /** Footer content to show below the graph (e.g., legend, stats) */
  footer?: ReactNode
  /** Additional className for the inline container */
  className?: string
  /** Whether the fullscreen button is disabled */
  disabled?: boolean
}

/**
 * Wrapper component that adds fullscreen/focus mode capability to graph views.
 * Renders the graph inline with a fullscreen toggle button, and opens a
 * near-full-viewport dialog when toggled.
 */
export function FullscreenGraphWrapper({
  children,
  title,
  subtitle,
  inlineHeight = '600px',
  headerControls,
  footer,
  className,
  disabled = false,
}: FullscreenGraphWrapperProps) {
  const { t } = useTranslation(fullscreenGraphWrapper_i18n_namespace)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const resolvedTitle = title ?? t('graphView')

  return (
    <>
      {/* Inline view with fullscreen toggle */}
      <div className={cn('relative', className)}>
        <div style={{ height: inlineHeight }} className="relative">
          {children}

          {/* Fullscreen toggle button */}
          <Button
            variant="outline"
            size="icon"
            className="absolute top-2 right-2 z-10 bg-surface/90 hover:bg-surface shadow-sm"
            onClick={() => setIsFullscreen(true)}
            disabled={disabled}
            aria-label={t('openFullscreen')}
          >
            <Maximize2 className="h-4 w-4" />
          </Button>
        </div>

        {/* Inline footer */}
        {footer && <div className="mt-4">{footer}</div>}
      </div>

      {/* Fullscreen dialog */}
      <DialogPrimitive.Root open={isFullscreen} onOpenChange={setIsFullscreen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            className={cn(
              'fixed inset-4 z-50 flex flex-col',
              'bg-surface',
              'border border-border-strong rounded-lg shadow-2xl',
              'data-[state=open]:animate-in data-[state=closed]:animate-out',
              'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
              'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
            )}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-border-strong shrink-0">
              <div className="flex items-center gap-4">
                <div>
                  <DialogPrimitive.Title className="text-lg font-semibold text-fg">
                    {resolvedTitle}
                  </DialogPrimitive.Title>
                  {subtitle && (
                    <DialogPrimitive.Description className="text-sm text-fg-muted">
                      {subtitle}
                    </DialogPrimitive.Description>
                  )}
                </div>
                {headerControls && (
                  <div className="flex items-center gap-2">
                    {headerControls}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => setIsFullscreen(false)}
                  aria-label={t('exitFullscreen')}
                >
                  <Minimize2 className="h-4 w-4" />
                </Button>
                <DialogPrimitive.Close asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('closeFullscreen')}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </DialogPrimitive.Close>
              </div>
            </div>

            {/* Graph content - takes remaining space */}
            <div className="flex-1 min-h-0 overflow-hidden">{children}</div>

            {/* Footer */}
            {footer && (
              <div className="px-4 py-3 border-t border-border-strong shrink-0">
                {footer}
              </div>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  )
}
