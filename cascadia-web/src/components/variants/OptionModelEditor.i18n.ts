// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    noFamilies:
      'No option families. Add one here, or from the option icon on a BOM line.',
    namePlaceholder: 'Colour',
    removeFamily: 'Remove family',
    removeValue: 'Remove {{value}}',
    addValuePlaceholder: 'Add value, press Enter',
    constraints: 'Constraints',
    constraint: 'Constraint',
    noConstraints:
      'No constraints. A constraint says: when these selections are made, these others are required.',
    when: 'When',
    require: 'Require',
    message: 'Message',
    messagePlaceholder: 'Without a display only 2 or 3 buttons fit',
    removeConstraint: 'Remove constraint',
  },
  'zh-CN': {
    noFamilies: '没有选项类别。可在此添加，或在物料清单行的选项图标中添加。',
    namePlaceholder: '颜色',
    removeFamily: '移除选项类别',
    removeValue: '移除 {{value}}',
    addValuePlaceholder: '输入值后按 Enter',
    constraints: '约束',
    constraint: '约束',
    noConstraints:
      '没有约束。约束的含义是：当做出这些选择时，同时要求做出另外一些选择。',
    when: '当',
    require: '要求',
    message: '消息',
    messagePlaceholder: '没有显示屏时只能容纳 2 或 3 个按钮',
    removeConstraint: '移除约束',
  },
} as const

export const optionModelEditor_i18n_namespace = bundle(
  'variants.optionModelEditor',
  messages,
)

declare global {
  interface I18nResources {
    'variants.optionModelEditor': typeof messages.en
  }
}
