// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    bomLineRefused: 'The BOM line was refused',
    notPlaced: '{{item}} was created, but not placed under {{parent}}',
    partCreated: 'Part created',
    underParent: '{{item}} is now under {{parent}}',
    topLevel: '{{item}} is now a top-level part of {{design}}',
    createFailed: 'Failed to create part',
    itemNumber: 'Item Number',
    itemNumberPlaceholder: 'Leave blank to auto-number',
    manufacture: 'Manufacture',
    purchase: 'Purchase',
    software: 'Software',
    phantom: 'Phantom',
    namePlaceholder: 'Part name',
    descriptionPlaceholder: 'Enter a description...',
    quantity: 'Quantity',
    findNumber: 'Find Number',
    blocked:
      'This design is under change control, so nothing can be created on main. Switch the page to a change-order or workspace branch and the part will be created there.',
    creating: 'Creating...',
    createAndAddToBom: 'Create and Add to BOM',
    createPart: 'Create Part',
  },
  'zh-CN': {
    bomLineRefused: '未能添加物料清单行',
    notPlaced: '{{item}} 已创建，但未能置于 {{parent}} 下',
    partCreated: '零件已创建',
    underParent: '{{item}} 已置于 {{parent}} 下',
    topLevel: '{{item}} 已作为顶层零件添加到 {{design}}',
    createFailed: '创建零件失败',
    itemNumber: '对象编号',
    itemNumberPlaceholder: '留空以自动编号',
    manufacture: '自制',
    purchase: '采购',
    software: '软件',
    phantom: '虚拟件',
    namePlaceholder: '零件名称',
    descriptionPlaceholder: '输入描述...',
    quantity: '数量',
    findNumber: '查找编号',
    blocked:
      '此设计空间处于变更控制中，不能在 main 上创建对象。请切换到工程变更单或工作区分支后再创建零件。',
    creating: '正在创建...',
    createAndAddToBom: '创建并添加到物料清单',
    createPart: '创建零件',
  },
} as const

export const createPartInDesignForm_i18n_namespace = bundle(
  'designs.createPartInDesignForm',
  messages,
)

declare global {
  interface I18nResources {
    'designs.createPartInDesignForm': typeof messages.en
  }
}
