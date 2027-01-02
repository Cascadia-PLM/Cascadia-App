// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    createdTitle: 'Issue created',
    createdDescription: '{{itemNumber}} has been created successfully',
    createFailed: 'Failed to create issue',
  },
  'zh-CN': {
    createdTitle: '问题已创建',
    createdDescription: '{{itemNumber}} 已创建',
    createFailed: '创建问题失败',
  },
} as const

export const issueNewRoute_i18n_namespace = bundle('issues.new', messages)

declare global {
  interface I18nResources {
    'issues.new': typeof messages.en
  }
}
