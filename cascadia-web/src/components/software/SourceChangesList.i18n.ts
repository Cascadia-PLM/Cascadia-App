// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    previous: 'Previous',
    thisCommit: 'This commit',
    showLineDiff: 'Show line diff',
  },
  'zh-CN': {
    previous: '之前',
    thisCommit: '此提交',
    showLineDiff: '显示行级差异',
  },
} as const

export const sourceChangesList_i18n_namespace = bundle(
  'software.sourceChangesList',
  messages,
)

declare global {
  interface I18nResources {
    'software.sourceChangesList': typeof messages.en
  }
}
