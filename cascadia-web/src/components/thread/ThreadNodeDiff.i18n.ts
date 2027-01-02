// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    domainRequirements: 'REQ',
    domainEngineering: 'EBOM',
    domainManufacturing: 'MBOM',
    domainValidation: 'TEST',
    changes: 'Changes ({{count}}):',
    more: '+{{count}} more',
  },
  'zh-CN': {
    domainRequirements: '需求',
    domainEngineering: 'EBOM',
    domainManufacturing: 'MBOM',
    domainValidation: '测试',
    changes: '更改（{{count}}）：',
    more: '另有 {{count}} 项',
  },
} as const

export const threadNodeDiff_i18n_namespace = bundle(
  'thread.threadNodeDiff',
  messages,
)

declare global {
  interface I18nResources {
    'thread.threadNodeDiff': typeof messages.en
  }
}
