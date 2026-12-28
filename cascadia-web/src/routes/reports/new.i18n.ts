// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    createFailed: 'Failed to create report',
    title: 'Create New Report',
    subtitle: 'Configure your report settings, columns, filters, and sorting',
  },
  'zh-CN': {
    createFailed: '创建报表失败',
    title: '创建新报表',
    subtitle: '配置报表设置、列、筛选条件和排序',
  },
} as const

export const reportNew_i18n_namespace = bundle('routes.reportNew', messages)

declare global {
  interface I18nResources {
    'routes.reportNew': typeof messages.en
  }
}
