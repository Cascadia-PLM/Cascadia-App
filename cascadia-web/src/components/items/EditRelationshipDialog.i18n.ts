// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    saveFailed: 'Failed to update relationship',
    title: 'Edit {{type}} Line',
    quantity: 'Quantity',
    quantityOptional: 'Quantity (optional)',
    bomQuantityHelp: 'A BOM line needs a decimal quantity, e.g. 4 or 2.5',
    quantityHelp: 'Quantity must be a decimal, e.g. 4 or 2.5',
    refDesignator: 'Ref Designator',
    findNumber: 'Find Number',
    targetExecution: 'Target execution',
    unspecified: 'Unspecified',
    targetExecutionHelp:
      'Pins this BOM line to an execution of the target revision.',
    optionCondition: 'Option condition',
    optionHelp: 'Change it from the option icon on the line.',
    emptyAttributes: 'No custom attributes on this line.',
  },
  'zh-CN': {
    saveFailed: '更新关系失败',
    title: '编辑 {{type}} 行',
    quantity: '数量',
    quantityOptional: '数量（可选）',
    bomQuantityHelp: '物料清单行需要填写数量（例如 4 或 2.5）',
    quantityHelp: '数量必须为数字（例如 4 或 2.5）',
    refDesignator: '元件位号',
    findNumber: '查找编号',
    targetExecution: '目标执行版本',
    unspecified: '未指定',
    targetExecutionHelp: '将此物料清单行固定到目标修订版本的执行版本。',
    optionCondition: '选项条件',
    optionHelp: '请在该行的选项图标中修改。',
    emptyAttributes: '此行没有自定义属性。',
  },
} as const

export const editRelationshipDialog_i18n_namespace = bundle(
  'items.editRelationshipDialog',
  messages,
)

declare global {
  interface I18nResources {
    'items.editRelationshipDialog': typeof messages.en
  }
}
