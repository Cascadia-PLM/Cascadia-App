// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    group: 'Manufacturing',
    workOrders: 'Work Orders',
    workInstructions: 'Work Instructions',
    physicalParts: 'Physical Parts',
    tools: 'Tools',
  },
  'zh-CN': {
    group: '制造',
    workOrders: '工单',
    workInstructions: '作业指导书',
    physicalParts: '实物零件',
    tools: '工装工具',
  },
} as const

export const manufacturingNav_i18n_namespace = bundle(
  'modules.manufacturing.nav',
  messages,
)

declare global {
  interface I18nResources {
    'modules.manufacturing.nav': typeof messages.en
  }
}
