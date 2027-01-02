// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    stateProperties: 'State Properties',
    stateId: 'State ID',
    namePlaceholder: 'e.g., Draft, Released',
    unassigned: 'Unassigned',
    descriptionPlaceholder: 'What does this state represent?',
    stateType: 'State Type',
    initialState: 'Initial State',
    initialStateHint: '(workflow starts here)',
    finalState: 'Final State',
    finalStateHint: '(workflow ends here)',
    onCompletion: 'On Completion',
    chooseCompletion: 'Choose release or cancel…',
    releaseOption: 'Release — merge branches, assign revisions',
    cancelOption: 'Cancel — archive branches without merging',
    completionRequired:
      'Required for change-order workflows: choose what completing the workflow here does.',
  },
  'zh-CN': {
    stateProperties: '状态属性',
    stateId: '状态 ID',
    namePlaceholder: '例如：草稿、已发布',
    unassigned: '未分配',
    descriptionPlaceholder: '此状态代表什么？',
    stateType: '状态类型',
    initialState: '初始状态',
    initialStateHint: '（工作流从此处开始）',
    finalState: '最终状态',
    finalStateHint: '（工作流从此处结束）',
    onCompletion: '完成时',
    chooseCompletion: '选择发布或取消...',
    releaseOption: '发布——合并分支并分配修订',
    cancelOption: '取消——归档分支但不合并',
    completionRequired:
      '工程变更单工作流必填：选择在此处完成工作流时执行的操作。',
  },
} as const

export const statePropertiesPanel_i18n_namespace = bundle(
  'components.lifecycles.statePropertiesPanel',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.statePropertiesPanel': typeof messages.en
  }
}
