// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    itemRemovedTitle: 'Item removed',
    removeOtherDesignTitle: 'Remove Item of Another Design',
    removeOtherDesignDescription:
      'Remove "{{item}}" from this workspace? It belongs to another design and stays there as it is. Any changes made to it on this workspace are discarded.',
    itemRemovedDescription: '{{item}} removed from workspace',
    removeFailed: 'Failed to remove item',
    deleteDraftTitle: 'Delete Draft Item',
    deleteDraftDescription:
      '"{{item}}" was created on this workspace and exists nowhere else. Removing it permanently deletes the draft.\n\nThis action cannot be undone.',
    deleteDraftAction: 'Delete Draft',
    discardChangesTitle: 'Discard Workspace Changes',
    discardChangesDescription:
      'Remove "{{item}}" from this workspace? The changes made on this workspace are discarded and the item reverts to its released version.\n\nThis action cannot be undone.',
    discardChangesAction: 'Discard Changes',
    totalCount: '{{count}} total',
    addedCount: '{{count}} added',
    modifiedCount: '{{count}} modified',
    deletedCount: '{{count}} deleted',
    noItemsTitle: 'No items in this workspace yet',
    noItemsDescription:
      'Check out items to this workspace to start working on them',
    removeFromWorkspace: 'Remove from workspace',
  },
  'zh-CN': {
    itemRemovedTitle: '已移除对象',
    removeOtherDesignTitle: '移除其他设计空间的对象',
    removeOtherDesignDescription:
      '要从工作区移除“{{item}}”吗？它属于其他设计空间，并会保持原样留在那里。在此工作区上对其所做的任何更改都将被丢弃。',
    itemRemovedDescription: '已从工作区移除 {{item}}',
    removeFailed: '移除对象失败',
    deleteDraftTitle: '删除草稿对象',
    deleteDraftDescription:
      '“{{item}}”是在此工作区创建的，其他位置不存在。移除它将永久删除该草稿。\n\n此操作无法撤销。',
    deleteDraftAction: '删除草稿',
    discardChangesTitle: '丢弃工作区更改',
    discardChangesDescription:
      '要从工作区移除“{{item}}”吗？在此工作区上所做的更改将被丢弃，对象将恢复到其已发布版本。\n\n此操作无法撤销。',
    discardChangesAction: '丢弃更改',
    totalCount: '共 {{count}} 个',
    addedCount: '新增 {{count}} 个',
    modifiedCount: '修改 {{count}} 个',
    deletedCount: '已删除 {{count}} 个',
    noItemsTitle: '此工作区还没有对象',
    noItemsDescription: '将对象检出到此工作区后即可开始处理',
    removeFromWorkspace: '从工作区移除',
  },
} as const

export const workspaceItemsPanel_i18n_namespace = bundle(
  'workspaces.itemsPanel',
  messages,
)

declare global {
  interface I18nResources {
    'workspaces.itemsPanel': typeof messages.en
  }
}
