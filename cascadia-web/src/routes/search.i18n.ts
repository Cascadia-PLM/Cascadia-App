// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'Search Results',
    matching: 'Items matching "{{term}}" across all item types',
    defaultSubtitle: 'Search and filter items across all item types',
    results: 'Results',
    found_one: '{{count}} item found',
    found_other: '{{count}} items found',
    type: 'Type',
    itemNumber: 'Item Number',
    revision: 'Rev',
    name: 'Name',
    state: 'State',
    program: 'Program',
    design: 'Design',
    modified: 'Modified',
    filterPlaceholder: 'Filter...',
    noResultsFor: 'No items found for "{{term}}"',
    noResults: 'No items found',
    emptyDescription:
      'Try a different search term, or broaden the type, program, or design filters.',
  },
  'zh-CN': {
    title: '搜索结果',
    matching: '在所有对象类型中匹配“{{term}}”的对象',
    defaultSubtitle: '在所有对象类型中搜索和筛选对象',
    results: '结果',
    found_one: '找到 {{count}} 个对象',
    found_other: '找到 {{count}} 个对象',
    type: '类型',
    itemNumber: '对象编号',
    revision: '修订',
    name: '名称',
    state: '状态',
    program: '项目',
    design: '设计空间',
    modified: '修改时间',
    filterPlaceholder: '筛选...',
    noResultsFor: '未找到匹配“{{term}}”的对象',
    noResults: '未找到对象',
    emptyDescription: '请尝试其他搜索词，或放宽类型、项目或设计空间筛选条件。',
  },
} as const

export const search_i18n_namespace = bundle('routes.search', messages)

declare global {
  interface I18nResources {
    'routes.search': typeof messages.en
  }
}
