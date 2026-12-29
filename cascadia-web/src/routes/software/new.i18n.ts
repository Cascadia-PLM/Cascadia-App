// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    createdTitle: 'Software created',
    createdDescription: '{{name}} has been created successfully',
    softwareItemFallback: 'Software item',
    createFailed: 'Failed to create software',
  },
  'zh-CN': {
    createdTitle: '软件已创建',
    createdDescription: '{{name}} 已成功创建',
    softwareItemFallback: '软件对象',
    createFailed: '创建软件失败',
  },
} as const

export const softwareNew_i18n_namespace = bundle('software.new', messages)

declare global {
  interface I18nResources {
    'software.new': typeof messages.en
  }
}
