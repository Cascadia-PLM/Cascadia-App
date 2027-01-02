// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loading: 'Loading where-used data...',
    notUsedInAssemblies: 'This item is not used in any assemblies.',
    notUsedInAccessibleAssemblies:
      'This item is not used in any assembly you have access to.',
    found_one: 'Found in {{count}} parent assembly',
    found_other: 'Found in {{count}} parent assemblies',
    itemNumber: 'Item Number',
    revision: 'Revision',
    state: 'State',
    depth: 'Depth',
    design: 'Design',
  },
  'zh-CN': {
    loading: '加载使用处数据中...',
    notUsedInAssemblies: '此对象未被任何装配使用。',
    notUsedInAccessibleAssemblies: '此对象未被您有权访问的任何装配使用。',
    found_one: '在 {{count}} 个父装配中找到',
    found_other: '在 {{count}} 个父装配中找到',
    itemNumber: '对象编号',
    revision: '修订',
    state: '状态',
    depth: '深度',
    design: '设计空间',
  },
} as const

export const whereUsedView_i18n_namespace = bundle(
  'items.whereUsedView',
  messages,
)

declare global {
  interface I18nResources {
    'items.whereUsedView': typeof messages.en
  }
}
