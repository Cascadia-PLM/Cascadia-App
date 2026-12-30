// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { RotateCcw, Tag } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  FILE_CATEGORY_OPTIONS,
  isFileCategory,
} from '@cascadia/commons/vault/file-categories'
import { fileCategoryMenu_i18n_namespace } from './FileCategoryMenu.i18n'
import type { FileCategory } from '@cascadia/commons/vault/file-categories'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import { Button } from '@/components/ui/Button'

export interface FileCategoryMenuProps {
  /** The file's current category, as stored */
  category: string | null | undefined
  /** 'manual' once a person has set the category; 'auto' while detected */
  categorySource: string | null | undefined
  /** Called with a category to override, or null to return to auto-detection */
  onChange: (category: FileCategory | null) => void
  disabled?: boolean
}

/**
 * Picker for correcting a file's category.
 *
 * Detection is only a guess from the filename — a PDF may be a spec, a
 * certificate, or a drawing — so every file's category is correctable, and the
 * menu says whether the current value was detected or chosen by someone.
 */
export function FileCategoryMenu({
  category,
  categorySource,
  onChange,
  disabled,
}: FileCategoryMenuProps) {
  const { t } = useTranslation(fileCategoryMenu_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const categoryLabels: Record<FileCategory, string> = {
    cad_model: tc('cadModel'),
    drawing: tc('drawing'),
    specification: tc('specification'),
    analysis: tc('analysis'),
    reference: tc('reference'),
    other: tc('other'),
  }
  const isManual = categorySource === 'manual'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          disabled={disabled}
          title={t('changeCategory')}
        >
          <Tag className="w-4 h-4" />
          <span className="sr-only">{t('changeCategory')}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>
          {tc('category')}
          <span className="ml-2 font-normal text-xs text-fg-muted">
            {isManual ? t('setManually') : t('autoDetected')}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={isFileCategory(category) ? category : ''}
          onValueChange={(value) => {
            if (isFileCategory(value)) onChange(value)
          }}
        >
          {FILE_CATEGORY_OPTIONS.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              {categoryLabels[option.value]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {isManual && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onChange(null)}>
              <RotateCcw className="mr-2 h-4 w-4" />
              {tc('resetToAuto')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
