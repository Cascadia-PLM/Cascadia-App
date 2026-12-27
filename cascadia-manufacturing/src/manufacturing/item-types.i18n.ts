// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const en = {
  WorkInstruction: 'Work Instruction',
  WorkInstruction_plural: 'Work Instructions',
  Tool: 'Tool',
  Tool_plural: 'Tools',
  PhysicalPart: 'Physical Part',
  PhysicalPart_plural: 'Physical Parts',
  WorkOrder: 'Work Order',
  WorkOrder_plural: 'Work Orders',
} as const

const zh = {
  WorkInstruction: '作业指导书',
  Tool: '工装工具',
  PhysicalPart: '实物零件',
  WorkOrder: '工单',
} as const

const messages = { en, 'zh-CN': zh } as const

export const manufacturingItemTypes_i18n_namespace = bundle(
  'modules.manufacturing.itemTypes',
  messages,
)

declare global {
  interface I18nResources {
    'modules.manufacturing.itemTypes': typeof messages.en
  }
}
