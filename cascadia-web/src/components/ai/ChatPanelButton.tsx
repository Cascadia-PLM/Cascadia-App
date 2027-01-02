// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ChatPanelButton - Edge button to open AI chat panel
 *
 * Positioned on the right side of the screen, vertically centered.
 * Slides out when panel is open.
 */

import { ChevronLeft, MessageSquare } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { chatPanelButton_i18n_namespace } from './ChatPanelButton.i18n'
import { useChatPanel } from '@/ai/chat-context'
import { cn } from '@/utils'

export function ChatPanelButton() {
  const { t } = useTranslation(chatPanelButton_i18n_namespace)
  const { toggleOpen, isOpen } = useChatPanel()

  return (
    <button
      onClick={toggleOpen}
      className={cn(
        // Position on right edge, vertically centered
        'fixed right-0 top-1/2 -translate-y-1/2 z-50',
        // Tab shape: rounded on left side only
        'flex h-24 w-10 items-center justify-center',
        'rounded-l-lg bg-accent text-white shadow-lg',
        'transition-all duration-300 ease-in-out',
        'hover:bg-accent-hover hover:w-12',
        'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
        // Slide with the panel when open
        isOpen && 'translate-x-full opacity-0 pointer-events-none',
      )}
      aria-label={isOpen ? t('closeChat') : t('openChat')}
    >
      <div className="flex flex-col items-center gap-1">
        <MessageSquare className="h-5 w-5" />
        <ChevronLeft className="h-4 w-4" />
      </div>
    </button>
  )
}
