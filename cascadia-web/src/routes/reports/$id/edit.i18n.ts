// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    updateFailed: 'Failed to update report',
    title: 'Edit Report',
    subtitle: 'Modify your report configuration',
  },
  'zh-CN': {
    updateFailed: '更新报表失败',
    title: '编辑报表',
    subtitle: '修改报表配置',
  },
} as const

export const reportEditRoute_i18n_namespace = bundle(
  'routes.reportEdit',
  messages,
)

declare global {
  interface I18nResources {
    'routes.reportEdit': typeof messages.en
  }
}
