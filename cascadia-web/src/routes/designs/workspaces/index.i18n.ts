// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    deleteTitle: 'Delete Workspace',
    deleteDescription:
      'Are you sure you want to delete the workspace "{{name}}" from {{designName}}?',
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
    title: 'My Workspaces',
    subtitle: 'Manage your private development branches',
    total: 'Total Workspaces',
    emptyTitle: 'No workspaces yet',
    emptyDescription:
      'Workspaces are private branches for development work. Create one when adding new items to a design.',
    workspaceCount_one: '{{count}} workspace',
    workspaceCount_other: '{{count}} workspaces',
    createdWithDate: 'Created {{date}}',
    locked: 'Locked',
  },
  'zh-CN': {
    deleteTitle: '删除工作区',
    deleteDescription: '确定要从 {{designName}} 中删除工作区“{{name}}”吗？',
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
    title: '我的工作区',
    subtitle: '管理您的私有开发分支',
    total: '工作区总数',
    emptyTitle: '暂无工作区',
    emptyDescription:
      '工作区是用于开发工作的私有分支。向设计空间添加新对象时可创建一个工作区。',
    workspaceCount_one: '{{count}} 个工作区',
    workspaceCount_other: '{{count}} 个工作区',
    createdWithDate: '创建于 {{date}}',
    locked: '已锁定',
  },
} as const

export const workspacesList_i18n_namespace = bundle(
  'routes.workspaces',
  messages,
)

declare global {
  interface I18nResources {
    'routes.workspaces': typeof messages.en
  }
}
