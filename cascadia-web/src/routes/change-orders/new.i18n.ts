// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    createdTitle: 'Change order created',
    createdDescription:
      '{{itemNumber}} has been created successfully with {{count}} design(s)',
    createFailed: 'Failed to create change order',
  },
  'zh-CN': {
    createdTitle: '工程变更单已创建',
    createdDescription:
      '{{itemNumber}} 已成功创建，并关联 {{count}} 个设计空间',
    createFailed: '创建工程变更单失败',
  },
} as const

export const changeOrderNew_i18n_namespace = bundle(
  'routes.changeOrderNew',
  messages,
)

declare global {
  interface I18nResources {
    'routes.changeOrderNew': typeof messages.en
  }
}
