// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'File applicability',
    ruleCount_one: '{{count}} applicability rule',
    ruleCount_other: '{{count}} applicability rules',
    description:
      'Common files are used by every execution. Otherwise the file is used when any rule below matches the selected options.',
    commonToAll: 'Common to all executions',
    executionShortcuts: 'Execution shortcuts',
    currentRules: 'Current rules',
    removeRule: 'Remove rule',
    addOptionRule: 'Add an option rule',
    addRule: 'Add rule',
  },
  'zh-CN': {
    title: '文件适用性',
    ruleCount_one: '{{count}} 条适用规则',
    ruleCount_other: '{{count}} 条适用规则',
    description:
      '通用文件适用于每个配置组合。否则，当下列任一规则与所选选项匹配时使用该文件。',
    commonToAll: '所有配置组合通用',
    executionShortcuts: '配置组合快捷方式',
    currentRules: '当前规则',
    removeRule: '移除规则',
    addOptionRule: '添加选项规则',
    addRule: '添加规则',
  },
} as const

export const fileApplicabilityPicker_i18n_namespace = bundle(
  'vault.fileApplicabilityPicker',
  messages,
)

declare global {
  interface I18nResources {
    'vault.fileApplicabilityPicker': typeof messages.en
  }
}
