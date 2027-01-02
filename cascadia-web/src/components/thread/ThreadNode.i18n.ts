// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    domainRequirements: 'REQ',
    domainEngineering: 'EBOM',
    domainManufacturing: 'MBOM',
    domainValidation: 'TEST',
    domainPhysical: 'PHYSICAL',
  },
  'zh-CN': {
    domainRequirements: '需求',
    domainEngineering: 'EBOM',
    domainManufacturing: 'MBOM',
    domainValidation: '测试',
    domainPhysical: '实物',
  },
} as const

export const threadNode_i18n_namespace = bundle('thread.threadNode', messages)

declare global {
  interface I18nResources {
    'thread.threadNode': typeof messages.en
  }
}
