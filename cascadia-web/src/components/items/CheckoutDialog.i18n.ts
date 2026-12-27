// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    workspace: 'Workspace',
    branch: 'branch',
    checkedOut: 'Item checked out',
    checkedOutDescription: '{{item}} has been checked out to {{branch}}',
    checkoutFailed: 'Failed to check out item',
    selectBranch: 'Select a branch',
    unknownBranch: 'Unknown branch',
    workspaceCreated: 'Workspace created and item checked out',
    workspaceCreatedDescription:
      '{{item}} has been checked out to {{workspace}}',
    title: 'Check Out Item',
    description:
      'Check out {{item}} to an ECO or workspace branch for editing. On an ECO branch, the item is added to that change order automatically.',
    loadingBranches: 'Loading branches...',
    checkoutTo: 'Checkout to:',
    existingChangeOrder: 'Existing Change Order',
    selectChangeOrderBranch: 'Select change-order branch',
    activeChangeOrders: 'Active change orders',
    locked: 'Locked',
    myWorkspace: 'My Workspace',
    sandbox: 'Personal sandbox for drafting changes',
    selectWorkspace: 'Select workspace',
    workspaces: 'Workspaces',
    createNewWorkspace: 'Create New Workspace',
    createNewWorkspaceHelp: 'Start a new private workspace for this design',
    alreadyCheckedOut: 'Already checked out',
    alreadyCheckedOutDescription:
      'This item is already checked out on this branch by {{user}}. Proceeding will override the existing checkout.',
    anotherUser: 'another user',
    noBranches:
      'No active ECO or workspace branches available for this design. Create a Change Order first, then check out items to it.',
    checkingOut: 'Checking out...',
    checkOut: 'Check Out',
  },
  'zh-CN': {
    workspace: '工作区',
    branch: '分支',
    checkedOut: '对象已检出',
    checkedOutDescription: '{{item}} 已检出到 {{branch}}',
    checkoutFailed: '检出对象失败',
    selectBranch: '选择分支',
    unknownBranch: '未知分支',
    workspaceCreated: '工作区已创建且对象已检出',
    workspaceCreatedDescription: '{{item}} 已检出到 {{workspace}}',
    title: '检出对象',
    description:
      '将 {{item}} 检出到工程变更单或工作区分支以进行编辑。在工程变更单分支上，该对象会自动添加到该变更单。',
    loadingBranches: '正在加载分支...',
    checkoutTo: '检出到：',
    existingChangeOrder: '现有工程变更单',
    selectChangeOrderBranch: '选择工程变更单分支',
    activeChangeOrders: '活跃的工程变更单',
    locked: '已锁定',
    myWorkspace: '我的工作区',
    sandbox: '用于起草变更的个人沙盒',
    selectWorkspace: '选择工作区',
    workspaces: '工作区',
    createNewWorkspace: '创建新工作区',
    createNewWorkspaceHelp: '为此设计空间创建新的私有工作区',
    alreadyCheckedOut: '已被检出',
    alreadyCheckedOutDescription:
      '此对象已被 {{user}} 检出到此分支。继续操作将覆盖现有检出。',
    anotherUser: '其他用户',
    noBranches:
      '此设计空间没有可用的活跃工程变更单或工作区分支。请先创建工程变更单，然后将对象检出到其中。',
    checkingOut: '检出中...',
    checkOut: '检出',
  },
} as const

export const checkoutDialog_i18n_namespace = bundle(
  'items.checkoutDialog',
  messages,
)

declare global {
  interface I18nResources {
    'items.checkoutDialog': typeof messages.en
  }
}
