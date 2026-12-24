// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

export const messages = {
  en: { language: 'Language' },
  'zh-CN': { language: '语言' },
}

export const languageSwitcher_i18n_namespace = bundle(
  'layout.languageSwitcher',
  messages,
)
