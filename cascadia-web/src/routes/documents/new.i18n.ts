// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    createdTitle: 'Document created',
    createdDescription: '{{itemNumber}} has been created successfully',
    createFailed: 'Failed to create document',
  },
  'zh-CN': {
    createdTitle: '文档已创建',
    createdDescription: '{{itemNumber}} 已成功创建',
    createFailed: '创建文档失败',
  },
} as const

export const documentNew_i18n_namespace = bundle('routes.documentNew', messages)

declare global {
  interface I18nResources {
    'routes.documentNew': typeof messages.en
  }
}
