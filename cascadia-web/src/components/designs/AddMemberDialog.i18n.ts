// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    addFailed: 'Failed to add design to family',
    title: 'Add Member to Family',
    description: 'Select a standalone design to add to the {{code}} family',
    searchPlaceholder: 'Search designs...',
    loading: 'Loading designs...',
    noMatching: 'No designs matching "{{query}}"',
    noEligible:
      'No eligible designs found. Designs must be standalone (no parent) and in the same program.',
    addToFamily: 'Add to Family',
  },
  'zh-CN': {
    addFailed: '将设计空间添加到设计族失败',
    title: '向设计族添加成员',
    description: '选择一个独立设计空间，添加到“{{code}}”设计族',
    searchPlaceholder: '搜索设计空间...',
    loading: '正在加载设计空间...',
    noMatching: '没有匹配“{{query}}”的设计空间',
    noEligible:
      '未找到符合条件的设计空间。设计空间必须为独立设计空间（无父级）且属于同一项目。',
    addToFamily: '添加到设计族',
  },
} as const

export const addMemberDialog_i18n_namespace = bundle(
  'designs.addMemberDialog',
  messages,
)

declare global {
  interface I18nResources {
    'designs.addMemberDialog': typeof messages.en
  }
}
