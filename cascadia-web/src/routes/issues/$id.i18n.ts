// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    updatedTitle: 'Issue updated',
    updatedDescription: '{{itemNumber}} has been updated successfully',
    deletedTitle: 'Issue deleted',
    deletedDescription: '{{itemNumber}} has been deleted',
    transitionedTitle: 'Issue transitioned',
    transitionedDescription: 'The issue state has been updated',
  },
  'zh-CN': {
    updatedTitle: '问题已更新',
    updatedDescription: '{{itemNumber}} 已更新',
    deletedTitle: '问题已删除',
    deletedDescription: '{{itemNumber}} 已删除',
    transitionedTitle: '问题已转换',
    transitionedDescription: '问题状态已更新',
  },
} as const

export const issueDetailRoute_i18n_namespace = bundle('issues.detail', messages)

declare global {
  interface I18nResources {
    'issues.detail': typeof messages.en
  }
}
