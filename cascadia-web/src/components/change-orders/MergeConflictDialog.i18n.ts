// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    emptyValue: '(empty)',
    mergeConflicts: 'Merge Conflicts Detected',
    mergeConflictsDescription:
      'The following items have been modified on the main branch since {{changeOrderNumber}} was created. Choose how to resolve each conflict before releasing.',
    blockingIssues: 'Blocking Issues',
    concurrentModifications: 'Concurrent Modifications',
    fieldConflictCount_one: '{{count}} field conflict',
    fieldConflictCount_other: '{{count}} field conflicts',
    base: 'Base',
    ours: 'Ours',
    theirs: 'Theirs',
    keepEcoChanges: 'Keep ECO Changes',
    keepMainVersion: 'Keep Main Version',
    skipItem: 'Skip Item',
    resolutionKeepOurs: 'Keep ours',
    resolutionKeepTheirs: 'Keep theirs',
    resolutionSkip: 'Skip',
    noConflictsToResolve: 'No conflicts to resolve.',
    resolving: 'Resolving...',
    resolveCount_one: 'Resolve {{count}} Conflict',
    resolveCount_other: 'Resolve {{count}} Conflicts',
  },
  'zh-CN': {
    emptyValue: '（空）',
    mergeConflicts: '检测到合并冲突',
    mergeConflictsDescription:
      '自创建 {{changeOrderNumber}} 以来，以下对象在 main 分支上已被修改。发布前请选择如何解决每个冲突。',
    blockingIssues: '阻塞问题',
    concurrentModifications: '并发修改',
    fieldConflictCount_one: '{{count}} 个字段冲突',
    fieldConflictCount_other: '{{count}} 个字段冲突',
    base: '基准',
    ours: '我方',
    theirs: '对方',
    keepEcoChanges: '保留工程变更单更改',
    keepMainVersion: '保留 main 版本',
    skipItem: '跳过对象',
    resolutionKeepOurs: '保留我方',
    resolutionKeepTheirs: '保留对方',
    resolutionSkip: '跳过',
    noConflictsToResolve: '没有需要解决的冲突。',
    resolving: '正在解决...',
    resolveCount_one: '解决 {{count}} 个冲突',
    resolveCount_other: '解决 {{count}} 个冲突',
  },
} as const

export const mergeConflictDialog_i18n_namespace = bundle(
  'changeOrders.mergeConflictDialog',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.mergeConflictDialog': typeof messages.en
  }
}
