// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    commitCount_one: '{{count}} commit',
    commitCount_other: '{{count}} commits',
  },
  'zh-CN': {
    commitCount_one: '{{count}} 个提交',
    commitCount_other: '{{count}} 个提交',
  },
} as const

export const commitNode_i18n_namespace = bundle(
  'versioning.commitNode',
  messages,
)

declare global {
  interface I18nResources {
    'versioning.commitNode': typeof messages.en
  }
}
