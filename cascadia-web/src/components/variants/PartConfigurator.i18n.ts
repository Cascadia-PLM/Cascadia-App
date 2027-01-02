// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    admittedBy: 'Admitted by',
    fixed: 'fixed',
    validConfiguration: 'Valid configuration',
    incomplete: 'Incomplete',
    droppedLines_one: '{{count}} line not selected',
    droppedLines_other: '{{count}} lines not selected',
    selectOptionsHint: 'Select options to preview the resolved BOM.',
    executionCode: 'Execution code',
    namePlaceholder: 'Black',
    saveAsExecution: 'Save as execution',
  },
  'zh-CN': {
    admittedBy: '准入条件',
    fixed: '固定',
    validConfiguration: '配置有效',
    incomplete: '不完整',
    droppedLines_one: '{{count}} 行未选中',
    droppedLines_other: '{{count}} 行未选中',
    selectOptionsHint: '选择选项以预览解析后的物料清单。',
    executionCode: '配置组合编码',
    namePlaceholder: '黑色',
    saveAsExecution: '保存为配置组合',
  },
} as const

export const partConfigurator_i18n_namespace = bundle(
  'variants.partConfigurator',
  messages,
)

declare global {
  interface I18nResources {
    'variants.partConfigurator': typeof messages.en
  }
}
