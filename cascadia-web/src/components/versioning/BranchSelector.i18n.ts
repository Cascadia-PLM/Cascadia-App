// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    workspaceNameRequired: 'Please enter a name for the workspace',
    createWorkspaceFailed: 'Failed to create workspace',
    changeOrderBranches: 'Change Order Branches',
    myWorkspaces: 'My Workspaces',
    createNew: 'Create New',
    newWorkspace: 'New Workspace...',
    createEco: 'Create ECO',
    createWorkspace: 'Create Workspace',
    createWorkspaceDescription:
      'Create a new private workspace branch for development work.',
    workspaceNameHelp:
      "Use a descriptive name like 'motor-redesign' or 'prototype-v2'",
  },
  'zh-CN': {
    workspaceNameRequired: '请输入工作区名称',
    createWorkspaceFailed: '创建工作区失败',
    changeOrderBranches: '工程变更单分支',
    myWorkspaces: '我的工作区',
    createNew: '新建',
    newWorkspace: '新建工作区...',
    createEco: '创建工程变更单',
    createWorkspace: '创建工作区',
    createWorkspaceDescription: '为开发工作创建一个新的私有工作区分支。',
    workspaceNameHelp:
      "使用描述性名称，例如 'motor-redesign' 或 'prototype-v2'",
  },
} as const

export const branchSelector_i18n_namespace = bundle(
  'versioning.branchSelector',
  messages,
)

declare global {
  interface I18nResources {
    'versioning.branchSelector': typeof messages.en
  }
}
