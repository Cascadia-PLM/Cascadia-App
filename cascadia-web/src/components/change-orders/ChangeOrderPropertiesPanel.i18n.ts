// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    submissionDate: 'Submission date',
    approvalDate: 'Approval date',
    noNarrative: 'No description, reason or impact has been written yet.',
    created: 'Created',
    lastModified: 'Last modified',
    impact: 'Impact',
  },
  'zh-CN': {
    submissionDate: '提交日期',
    approvalDate: '批准日期',
    noNarrative: '尚未填写描述、原因或影响。',
    created: '创建时间',
    lastModified: '最后修改',
    impact: '影响',
  },
} as const

export const changeOrderPropertiesPanel_i18n_namespace = bundle(
  'changeOrders.changeOrderPropertiesPanel',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.changeOrderPropertiesPanel': typeof messages.en
  }
}
