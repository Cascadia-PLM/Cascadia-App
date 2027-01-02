// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    updatedTitle: 'Change order updated',
    updatedDescription: '{{itemNumber}} has been updated successfully',
    deletedTitle: 'Change order deleted',
    deletedDescription: '{{itemNumber}} has been deleted',
  },
  'zh-CN': {
    updatedTitle: '工程变更单已更新',
    updatedDescription: '{{itemNumber}} 已成功更新',
    deletedTitle: '工程变更单已删除',
    deletedDescription: '{{itemNumber}} 已删除',
  },
} as const

export const changeOrderDetailRoute_i18n_namespace = bundle(
  'routes.changeOrderDetail',
  messages,
)

declare global {
  interface I18nResources {
    'routes.changeOrderDetail': typeof messages.en
  }
}
