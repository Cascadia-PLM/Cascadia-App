// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    program: 'Program',
    qty: 'Qty',
    created: 'Created',
    filterPlaceholder: 'Filter...',
    openMenu: 'Open menu',
    viewDetails: 'View details',
    archive: 'Archive',
    emptyMessage: 'No designs found',
    emptyDescription: 'Create your first design to get started',
    exportFilename: '设计空间',
  },
  'zh-CN': {
    program: '项目',
    qty: '数量',
    created: '创建时间',
    filterPlaceholder: '筛选...',
    openMenu: '打开菜单',
    viewDetails: '查看详情',
    archive: '归档',
    emptyMessage: '未找到设计空间',
    emptyDescription: '创建您的第一个设计空间以开始使用',
    exportFilename: '设计空间',
  },
} as const

export const designTable_i18n_namespace = bundle('designs.table', messages)

declare global {
  interface I18nResources {
    'designs.table': typeof messages.en
  }
}
