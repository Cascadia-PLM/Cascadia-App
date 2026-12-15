// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Check, Languages } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { languageSwitcher_i18n_namespace } from './LanguageSwitcher.i18n'
import type { Locale } from '@/i18n/locales'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import { LOCALE_NAMES } from '@/i18n/locales'
import { cn } from '@/utils'

export function LanguageSwitcher({ className }: { className?: string }) {
  const { t, i18n } = useTranslation(languageSwitcher_i18n_namespace)
  const current = i18n.resolvedLanguage ?? i18n.language
  const locales = Object.entries(LOCALE_NAMES) as Array<[Locale, string]>

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            'p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors',
            className,
          )}
          aria-label={t('language')}
          title={t('language')}
          data-testid="language-switcher"
        >
          <Languages size={18} className="text-gray-600 dark:text-gray-300" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {locales.map(([locale, name]) => (
          <DropdownMenuItem
            key={locale}
            onClick={() => void i18n.changeLanguage(locale)}
            className="flex cursor-pointer items-center justify-between gap-3"
            data-testid={`language-${locale}`}
          >
            <span>{name}</span>
            {current === locale && <Check className="h-4 w-4" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
