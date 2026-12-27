// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    deleteTitle: 'Delete Workspace',
    deleteDescription:
      'Are you sure you want to delete the workspace "{{name}}"?',
    deleteDraftWarning_one:
      'This will permanently delete {{count}} item that exists only on this workspace.',
    deleteDraftWarning_other:
      'This will permanently delete {{count}} items that exist only on this workspace.',
    deleteIrreversible: 'This action cannot be undone.',
    deleteWorkspace: 'Delete Workspace',
    deleteWorkspaceAndItems_one: 'Delete Workspace and {{count}} Item',
    deleteWorkspaceAndItems_other: 'Delete Workspace and {{count}} Items',
    deletedTitle: 'Workspace deleted',
    deletedDescription: '"{{name}}" has been deleted',
    deleteFailed: 'Failed to delete workspace',
    workspace: 'Workspace',
    convertToEco: 'Convert to ECO',
    mergeToEco: 'Merge to ECO',
    overview: 'Overview',
    items: 'Items',
    commits: 'Commits ({{count}})',
    summary: 'Workspace Summary',
    summaryDescription: 'Overview of your workspace changes',
    workspaceName: 'Workspace Name',
    design: 'Design',
    itemCount_one: '{{count}} item',
    itemCount_other: '{{count}} items',
    created: 'Created',
    actions: 'Workspace Actions',
    actionsDescription: 'Convert or merge this workspace',
    convertDescription:
      'Create a new Engineering Change Order from all items in this workspace. This will move all changes to a formal change control process.',
    mergeTitle: 'Merge to Existing ECO',
    mergeDescription:
      'Add all items from this workspace to an existing ECO. This combines your workspace changes with other changes already in the ECO.',
    commitHistory: 'Commit History',
    commitHistoryDescription: 'All commits made on this workspace branch',
    loadingCommits: 'Loading commits...',
    noCommits: 'No commits yet',
    noCommitsDescription:
      'Commits will appear here as you save changes to items',
    noMessage: '(No message)',
    ecoCreatedTitle: 'ECO created',
    ecoCreatedDescription: 'Successfully created {{number}}',
    mergedTitle: 'Workspace merged',
    mergedDescription: 'Items added to ECO',
  },
  'zh-CN': {
    deleteTitle: '删除工作区',
    deleteDescription: '确定要删除工作区“{{name}}”吗？',
    deleteDraftWarning_one: '这将永久删除仅存在于该工作区的 {{count}} 个对象。',
    deleteDraftWarning_other:
      '这将永久删除仅存在于该工作区的 {{count}} 个对象。',
    deleteIrreversible: '此操作无法撤销。',
    deleteWorkspace: '删除工作区',
    deleteWorkspaceAndItems_one: '删除工作区及 {{count}} 个对象',
    deleteWorkspaceAndItems_other: '删除工作区及 {{count}} 个对象',
    deletedTitle: '工作区已删除',
    deletedDescription: '“{{name}}”已删除',
    deleteFailed: '删除工作区失败',
    workspace: '工作区',
    convertToEco: '转换为工程变更单',
    mergeToEco: '合并到工程变更单',
    overview: '概览',
    items: '对象',
    commits: '提交 ({{count}})',
    summary: '工作区摘要',
    summaryDescription: '工作区变更概览',
    workspaceName: '工作区名称',
    design: '设计空间',
    itemCount_one: '{{count}} 个对象',
    itemCount_other: '{{count}} 个对象',
    created: '创建时间',
    actions: '工作区操作',
    actionsDescription: '转换或合并此工作区',
    convertDescription:
      '从该工作区中的所有对象创建一个新的工程变更单。这会将所有变更纳入正式的变更控制流程。',
    mergeTitle: '合并到现有工程变更单',
    mergeDescription:
      '将该工作区中的所有对象添加到现有工程变更单。这会将您的工作区变更与工程变更单中已有的其他变更合并。',
    commitHistory: '提交历史',
    commitHistoryDescription: '此工作区分支上的所有提交',
    loadingCommits: '正在加载提交...',
    noCommits: '暂无提交',
    noCommitsDescription: '保存对象变更后，提交记录会显示在这里',
    noMessage: '（无消息）',
    ecoCreatedTitle: '工程变更单已创建',
    ecoCreatedDescription: '成功创建 {{number}}',
    mergedTitle: '工作区已合并',
    mergedDescription: '对象已添加到工程变更单',
  },
} as const

export const workspaceDetail_i18n_namespace = bundle(
  'routes.workspaceDetail',
  messages,
)

declare global {
  interface I18nResources {
    'routes.workspaceDetail': typeof messages.en
  }
}
