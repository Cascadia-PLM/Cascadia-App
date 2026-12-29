// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    signOffWorkflow: 'Sign Off Workflow',
    transitionDescription: 'Transition {{number}} to the next workflow step',
    currentState: 'Current State',
    targetState: 'Target State',
    selectTargetState: 'Select Target State',
    guardFailed: 'Guard "{{name}}" failed',
    releasePreview: 'Release Preview',
    loadingPreview: 'Loading preview...',
    mergeToMain:
      '{{designs}} design(s), {{items}} item(s) will be merged to main',
    itemsCount: '{{count}} item(s)',
    revisionsPrefix: ', revisions: ',
    transitionWillMerge:
      'This transition will merge ECO changes to main and assign revisions.',
    abandonTitle: 'This will abandon {{number}}',
    abandonDescription:
      "Nothing is merged to main and no revisions are assigned. The change order's branches are archived for audit, and the work on them is not released.",
    commentsOptional: 'Comments (Optional)',
    commentsPlaceholder: 'Add any notes about this transition...',
    processing: 'Processing...',
    confirmTransition: 'Confirm Transition',
  },
  'zh-CN': {
    signOffWorkflow: '工作流签核',
    transitionDescription: '将 {{number}} 转换到下一个工作流步骤',
    currentState: '当前状态',
    targetState: '目标状态',
    selectTargetState: '选择目标状态',
    guardFailed: '校验条件“{{name}}”未通过',
    releasePreview: '发布预览',
    loadingPreview: '正在加载预览...',
    mergeToMain: '将把 {{designs}} 个设计空间、{{items}} 个对象合并到 main',
    itemsCount: '{{count}} 个对象',
    revisionsPrefix: '，修订：',
    transitionWillMerge: '此转换会将 ECO 的更改合并到 main 并分配修订。',
    abandonTitle: '这将放弃 {{number}}',
    abandonDescription:
      '不会向 main 合并任何内容，也不会分配修订。工程变更单的分支将归档以供审计，其上的工作不会被发布。',
    commentsOptional: '评论（可选）',
    commentsPlaceholder: '添加关于此转换的备注...',
    processing: '处理中...',
    confirmTransition: '确认转换',
  },
} as const

export const transitionDialog_i18n_namespace = bundle(
  'components.lifecycles.transitionDialog',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.transitionDialog': typeof messages.en
  }
}
