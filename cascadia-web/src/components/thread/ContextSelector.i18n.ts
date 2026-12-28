// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    tagTypeBaseline: 'Baselines',
    tagTypeRelease: 'Releases',
    tagTypeMilestone: 'Milestones',
    tagTypeChangeOrderRelease: 'Change Order Releases',
    tagsTab: 'Tags ({{count}})',
    branchesTab: 'Branches ({{count}})',
    commitsTab: 'Commits ({{count}})',
    releasedMain: 'Released (main)',
    noTags:
      'No tags available. Use "Released (main)" to compare against the current state.',
    noBranches: 'No branches available.',
    noCommits: 'No commits available.',
  },
  'zh-CN': {
    tagTypeBaseline: '基线',
    tagTypeRelease: '发布版本',
    tagTypeMilestone: '里程碑',
    tagTypeChangeOrderRelease: '工程变更单发布',
    tagsTab: '标签 ({{count}})',
    branchesTab: '分支 ({{count}})',
    commitsTab: '提交 ({{count}})',
    releasedMain: '已发布（主分支）',
    noTags: '没有可用的标签。使用“已发布（主分支）”与当前状态比较。',
    noBranches: '没有可用的分支。',
    noCommits: '没有可用的提交。',
  },
} as const

export const contextSelector_i18n_namespace = bundle(
  'thread.contextSelector',
  messages,
)

declare global {
  interface I18nResources {
    'thread.contextSelector': typeof messages.en
  }
}
