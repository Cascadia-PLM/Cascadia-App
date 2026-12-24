// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    group: 'System Architecture',
    systemElements: 'System Elements',
    interfaces: 'Interfaces',
  },
  'zh-CN': {
    group: '系统架构',
    systemElements: '系统元素',
    interfaces: '接口',
  },
} as const

export const systemArchitectureNav_i18n_namespace = bundle(
  'modules.systemArchitecture.nav',
  messages,
)

declare global {
  interface I18nResources {
    'modules.systemArchitecture.nav': typeof messages.en
  }
}
