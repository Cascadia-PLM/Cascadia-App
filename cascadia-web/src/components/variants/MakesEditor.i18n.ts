// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    execution: 'Execution',
    noExecutions:
      'No executions yet. An execution is a named, complete set of selections; save one from the configurator or add one here.',
    namePlaceholder: 'Name, e.g. Black',
    notSelected: 'not selected',
    removeExecution: 'Remove execution',
  },
  'zh-CN': {
    execution: '配置组合',
    noExecutions:
      '尚无配置组合。配置组合是一组有名称的完整选择；可在配置器中保存一个，或在此添加。',
    namePlaceholder: '名称，例如黑色',
    notSelected: '未选择',
    removeExecution: '移除配置组合',
  },
} as const

export const makesEditor_i18n_namespace = bundle(
  'variants.makesEditor',
  messages,
)

declare global {
  interface I18nResources {
    'variants.makesEditor': typeof messages.en
  }
}
