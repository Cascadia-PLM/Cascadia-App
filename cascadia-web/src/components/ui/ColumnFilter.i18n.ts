// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    filterColumn: 'Filter {{column}}',
    filterColumnHeading: 'Filter {{column}}',
    typeToFilter: 'Type to filter...',
    clearFilterText: 'Clear filter text',
    min: 'Min',
    max: 'Max',
    noMin: 'No min',
    noMax: 'No max',
  },
  'zh-CN': {
    filterColumn: '筛选 {{column}}',
    filterColumnHeading: '筛选 {{column}}',
    typeToFilter: '输入以筛选...',
    clearFilterText: '清除筛选文本',
    min: '最小值',
    max: '最大值',
    noMin: '无最小值',
    noMax: '无最大值',
  },
} as const

export const columnFilter_i18n_namespace = bundle('ui.columnFilter', messages)

declare global {
  interface I18nResources {
    'ui.columnFilter': typeof messages.en
  }
}
