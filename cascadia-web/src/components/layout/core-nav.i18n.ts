// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    group: 'PLM',
    changeOrders: 'Change Orders',
    parts: 'Parts',
    software: 'Software',
    documents: 'Documents',
    files: 'Files',
    issues: 'Issues',
    tasks: 'Tasks',
  },
  'zh-CN': {
    group: 'PLM',
    changeOrders: '工程变更单',
    parts: '零件',
    software: '软件',
    documents: '文档',
    files: '文件',
    issues: '问题',
    tasks: '任务',
  },
} as const

export const coreNav_i18n_namespace = bundle('layout.coreNav', messages)

declare global {
  interface I18nResources {
    'layout.coreNav': typeof messages.en
  }
}
