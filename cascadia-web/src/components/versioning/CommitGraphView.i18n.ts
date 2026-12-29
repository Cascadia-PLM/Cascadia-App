// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadFailed: 'Failed to load commit graph. Please try again.',
    loading: 'Loading commit graph...',
    noCommits: 'No commits yet',
    noCommitsDescription: 'Commits will appear here once changes are made',
    legendParent: 'parent',
    legendMerge: 'merge',
    designHistory: 'Design History',
    commitCount_one: '{{count}} commit',
    commitCount_other: '{{count}} commits',
  },
  'zh-CN': {
    loadFailed: '加载提交图谱失败，请重试。',
    loading: '正在加载提交图谱...',
    noCommits: '暂无提交',
    noCommitsDescription: '进行更改后，提交将显示在此处',
    legendParent: '父提交',
    legendMerge: '合并',
    designHistory: '设计历史',
    commitCount_one: '{{count}} 个提交',
    commitCount_other: '{{count}} 个提交',
  },
} as const

export const commitGraphView_i18n_namespace = bundle(
  'versioning.commitGraphView',
  messages,
)

declare global {
  interface I18nResources {
    'versioning.commitGraphView': typeof messages.en
  }
}
