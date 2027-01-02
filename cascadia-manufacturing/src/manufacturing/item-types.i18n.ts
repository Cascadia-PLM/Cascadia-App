// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const names = {
  en: {
    WorkInstruction: 'Work Instruction',
    WorkInstruction_plural: 'Work Instructions',
    Tool: 'Tool',
    Tool_plural: 'Tools',
    PhysicalPart: 'Physical Part',
    PhysicalPart_plural: 'Physical Parts',
    WorkOrder: 'Work Order',
    WorkOrder_plural: 'Work Orders',
  } as const,
  'zh-CN': {
    WorkInstruction: '作业指导书',
    WorkInstruction_plural: '作业指导书',
    Tool: '工装工具',
    Tool_plural: '工装工具',
    PhysicalPart: '实物零件',
    PhysicalPart_plural: '实物零件',
    WorkOrder: '工单',
    WorkOrder_plural: '工单',
  } as const,
} as const

bundle('modules.manufacturing.itemTypes', names)

const descriptions = {
  en: {
    WorkInstruction: 'A reusable instruction template for building a part',
    Tool: 'A tool, fixture, or resource used in manufacturing or quality',
    PhysicalPart: 'A serialized or lot-tracked physical instance of a part',
    WorkOrder: 'An order to produce a quantity of a part with its traveler',
  } as const,
  'zh-CN': {
    WorkInstruction: '用于制造零件的可复用作业指导书模板',
    Tool: '制造或质量中使用的工装、夹具或资源',
    PhysicalPart: '零件的序列号或批次追踪实物实例',
    WorkOrder: '按工单旅行卡生产一定数量零件的指令',
  } as const,
} as const

bundle('modules.manufacturing.itemTypes.description', descriptions)

declare global {
  interface I18nResources {
    'modules.manufacturing.itemTypes': typeof names.en
    'modules.manufacturing.itemTypes.description': typeof descriptions.en
  }
}
