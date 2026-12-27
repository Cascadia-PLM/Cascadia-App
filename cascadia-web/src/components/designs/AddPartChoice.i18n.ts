// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    createNew: 'Create New',
    useExisting: 'Use Existing',
  },
  'zh-CN': {
    createNew: '新建',
    useExisting: '使用现有',
  },
} as const

export const addPartChoice_i18n_namespace = bundle(
  'designs.addPartChoice',
  messages,
)

declare global {
  interface I18nResources {
    'designs.addPartChoice': typeof messages.en
  }
}
