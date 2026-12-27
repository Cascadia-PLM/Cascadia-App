// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadError: 'Failed to load program history graph. Please try again.',
    loadingHistory: 'Loading program history...',
    noCommitsYet: 'No commits yet',
    noCommitsDescription:
      'Commits will appear here once changes are made to designs in this program',
    legendChangeOrder: 'Change order',
    legendParent: 'parent',
    legendMerge: 'merge',
    crossDesignCount_one: '{{count}} cross-design change order',
    crossDesignCount_other: '{{count}} cross-design change orders',
    designSummary_one: '{{count}} design',
    designSummary_other: '{{count}} designs',
    commitSummary_one: '{{count}} commit',
    commitSummary_other: '{{count}} commits',
    historySubtitle: '{{designs}}, {{commits}}',
    historySubtitleWithCross: '{{designs}}, {{commits}} - {{crossDesign}}',
    programHistory: 'Program History',
  },
  'zh-CN': {
    loadError: '加载项目历史图谱失败，请重试。',
    loadingHistory: '正在加载项目历史...',
    noCommitsYet: '暂无提交',
    noCommitsDescription: '对该项目中的设计空间进行更改后，提交将显示在这里',
    legendChangeOrder: '工程变更单',
    legendParent: '父提交',
    legendMerge: '合并',
    crossDesignCount_one: '{{count}} 个跨设计空间工程变更单',
    crossDesignCount_other: '{{count}} 个跨设计空间工程变更单',
    designSummary_one: '{{count}} 个设计空间',
    designSummary_other: '{{count}} 个设计空间',
    commitSummary_one: '{{count}} 个提交',
    commitSummary_other: '{{count}} 个提交',
    historySubtitle: '{{designs}}，{{commits}}',
    historySubtitleWithCross: '{{designs}}，{{commits}} - {{crossDesign}}',
    programHistory: '项目历史',
  },
} as const

export const programHistory_i18n_namespace = bundle(
  'programs.history',
  messages,
)

declare global {
  interface I18nResources {
    'programs.history': typeof messages.en
  }
}
