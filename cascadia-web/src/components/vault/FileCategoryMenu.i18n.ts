// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    changeCategory: 'Change category',
    setManually: 'set manually',
    autoDetected: 'auto-detected',
    resetToAuto: 'Reset to auto-detected',
  },
  'zh-CN': {
    changeCategory: '更改类别',
    setManually: '手动设置',
    autoDetected: '自动检测',
    resetToAuto: '重置为自动检测',
  },
} as const

export const fileCategoryMenu_i18n_namespace = bundle(
  'vault.fileCategoryMenu',
  messages,
)

declare global {
  interface I18nResources {
    'vault.fileCategoryMenu': typeof messages.en
  }
}
