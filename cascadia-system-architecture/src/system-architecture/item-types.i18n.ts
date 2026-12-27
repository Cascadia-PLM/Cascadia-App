// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const en = {
  SystemElement: 'System Element',
  SystemElement_plural: 'System Elements',
  Interface: 'Interface',
  Interface_plural: 'Interfaces',
} as const

const zh = {
  SystemElement: '系统元素',
  Interface: '接口',
} as const

const messages = { en, 'zh-CN': zh } as const

export const systemArchitectureItemTypes_i18n_namespace = bundle(
  'modules.systemArchitecture.itemTypes',
  messages,
)

declare global {
  interface I18nResources {
    'modules.systemArchitecture.itemTypes': typeof messages.en
  }
}
