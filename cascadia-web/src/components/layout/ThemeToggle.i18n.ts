// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    toggleTheme: 'Toggle theme',
    switchToDark: 'Switch to dark mode',
    switchToLight: 'Switch to light mode',
  },
  'zh-CN': {
    toggleTheme: '切换主题',
    switchToDark: '切换到深色模式',
    switchToLight: '切换到浅色模式',
  },
} as const

export const themeToggle_i18n_namespace = bundle('layout.themeToggle', messages)

declare global {
  interface I18nResources {
    'layout.themeToggle': typeof messages.en
  }
}
