// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    tag: 'Tag {{id}}',
    commit: 'Commit {{id}}',
    historicalState: 'Historical State',
    viewingHistorical: 'VIEWING HISTORICAL STATE',
    returnToCurrent: 'Return to Current',
    notice:
      'All data shown reflects the state at this point in time. Edit and create actions are disabled.',
  },
  'zh-CN': {
    tag: '标签 {{id}}',
    commit: '提交 {{id}}',
    historicalState: '历史状态',
    viewingHistorical: '正在查看历史状态',
    returnToCurrent: '返回当前状态',
    notice: '显示的所有数据反映该时间点的状态。编辑和创建操作已禁用。',
  },
} as const

export const historicalViewBanner_i18n_namespace = bundle(
  'designs.historicalViewBanner',
  messages,
)

declare global {
  interface I18nResources {
    'designs.historicalViewBanner': typeof messages.en
  }
}
