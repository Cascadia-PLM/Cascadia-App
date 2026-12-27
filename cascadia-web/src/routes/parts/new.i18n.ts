// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    createdTitle: 'Part created',
    createdDescription: '{{number}} has been created successfully',
    attachFailed_one: 'Part created, but the image could not be attached',
    attachFailed_other: 'Part created, but the images could not be attached',
    createFailed: 'Failed to create part',
  },
  'zh-CN': {
    createdTitle: '零件已创建',
    createdDescription: '{{number}} 创建成功',
    attachFailed_one: '零件已创建，但图片无法附加',
    attachFailed_other: '零件已创建，但图片无法附加',
    createFailed: '创建零件失败',
  },
} as const

export const partNew_i18n_namespace = bundle('routes.partNew', messages)

declare global {
  interface I18nResources {
    'routes.partNew': typeof messages.en
  }
}
