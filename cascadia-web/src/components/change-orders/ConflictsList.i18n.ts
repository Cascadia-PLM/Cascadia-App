// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    emptyValue: '(empty)',
    field: 'Field',
    base: 'Base',
    ours: 'Ours',
    theirs: 'Theirs',
    couldNotPull: 'Could Not Pull Changes',
    pleaseTryAgain: 'Please try again.',
    blocking: 'Blocking',
    reviewed: 'Reviewed',
    needsReReview: 'Needs Re-Review',
    reviewedBy: 'Reviewed by {{name}} on {{date}}',
    previouslyReviewedBy: 'Previously reviewed by {{name}} on {{date}}',
    oursBranch: 'Ours ({{branch}})',
    theirsBranch: 'Theirs ({{branch}})',
    fieldConflictCount_one: '{{count}} field conflict',
    fieldConflictCount_other: '{{count}} field conflicts',
    pulling: 'Pulling...',
    pullFromMain: 'Pull latest changes from Main',
    viewEco: 'View {{number}}',
    marking: 'Marking...',
    markAsReviewed: 'Mark as Reviewed',
    removing: 'Removing...',
    removeReview: 'Remove Review',
    conflictDetected: '{{type}} detected',
    failedCheckConflicts: 'Failed to check for conflicts',
    checkingConflicts: 'Checking for conflicts...',
    noConflicts: 'No conflicts detected',
    readyToRelease: 'This ECO is ready to be released.',
    conflictCount_one: '{{count}} conflict detected',
    conflictCount_other: '{{count}} conflicts detected',
    blockingCount: '{{count}} blocking',
    warningCount_one: '{{count}} warning',
    warningCount_other: '{{count}} warnings',
    reviewedCount: '({{count}} reviewed)',
    resolveBeforeReleasing: 'Resolve before releasing',
    thisChangeOrder: 'this change order',
  },
  'zh-CN': {
    emptyValue: '（空）',
    field: '字段',
    base: '基准',
    ours: '我方',
    theirs: '对方',
    couldNotPull: '无法拉取变更',
    pleaseTryAgain: '请重试。',
    blocking: '阻塞',
    reviewed: '已评审',
    needsReReview: '需重新评审',
    reviewedBy: '由 {{name}} 于 {{date}} 评审',
    previouslyReviewedBy: '之前由 {{name}} 于 {{date}} 评审',
    oursBranch: '我方（{{branch}}）',
    theirsBranch: '对方（{{branch}}）',
    fieldConflictCount_one: '{{count}} 个字段冲突',
    fieldConflictCount_other: '{{count}} 个字段冲突',
    pulling: '正在拉取...',
    pullFromMain: '从 main 拉取最新变更',
    viewEco: '查看 {{number}}',
    marking: '正在标记...',
    markAsReviewed: '标记为已评审',
    removing: '正在移除...',
    removeReview: '移除评审',
    conflictDetected: '检测到 {{type}}',
    failedCheckConflicts: '检查冲突失败',
    checkingConflicts: '正在检查冲突...',
    noConflicts: '未检测到冲突',
    readyToRelease: '此工程变更单已可发布。',
    conflictCount_one: '检测到 {{count}} 个冲突',
    conflictCount_other: '检测到 {{count}} 个冲突',
    blockingCount: '{{count}} 个阻塞',
    warningCount_one: '{{count}} 个警告',
    warningCount_other: '{{count}} 个警告',
    reviewedCount: '（已评审 {{count}} 个）',
    resolveBeforeReleasing: '发布前解决',
    thisChangeOrder: '此工程变更单',
  },
} as const

export const conflictsList_i18n_namespace = bundle(
  'changeOrders.conflictsList',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.conflictsList': typeof messages.en
  }
}
