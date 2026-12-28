// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    main: 'Main',
    tagFallback: 'Tag',
    commitWithId: 'Commit {{id}}',
  },
  'zh-CN': {
    main: 'main',
    tagFallback: '标签',
    commitWithId: '提交 {{id}}',
  },
} as const

export const versionContextSelector_i18n_namespace = bundle(
  'versioning.versionContextSelector',
  messages,
)

declare global {
  interface I18nResources {
    'versioning.versionContextSelector': typeof messages.en
  }
}
