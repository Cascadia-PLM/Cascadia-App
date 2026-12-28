// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    dialogTitle: 'Create Workspace',
    dialogDescription:
      'Create a new workspace for {{designName}}. Workspaces are private branches where you can draft changes before creating an ECO.',
    thisDesign: 'this design',
    namePlaceholder: 'e.g., my-feature, bug-fix, draft-changes',
    nameHint: 'Use lowercase letters, numbers, and hyphens only',
    validationError: 'Validation Error',
    nameRequired: 'Workspace name is required',
    createWorkspace: 'Create Workspace',
    createdTitle: 'Workspace created',
    createdDescription:
      'Workspace "{{workspaceName}}" has been created successfully',
    createFailed: 'Failed to create workspace',
  },
  'zh-CN': {
    dialogTitle: '创建工作区',
    dialogDescription:
      '为 {{designName}} 创建新工作区。工作区是私有分支，你可以在创建工程变更单之前在其中起草变更。',
    thisDesign: '此设计空间',
    namePlaceholder: '例如：my-feature、bug-fix、draft-changes',
    nameHint: '仅可使用小写字母、数字和连字符',
    validationError: '验证错误',
    nameRequired: '工作区名称为必填项',
    createWorkspace: '创建工作区',
    createdTitle: '工作区已创建',
    createdDescription: '工作区“{{workspaceName}}”已成功创建',
    createFailed: '创建工作区失败',
  },
} as const

export const createWorkspaceDialog_i18n_namespace = bundle(
  'workspaces.createWorkspaceDialog',
  messages,
)

declare global {
  interface I18nResources {
    'workspaces.createWorkspaceDialog': typeof messages.en
  }
}
