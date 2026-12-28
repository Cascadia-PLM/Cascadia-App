// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    designHelp: 'The design this document belongs to',
    branchRequiredError: 'Please select a branch to create this document on',
    branchRequiredHelp:
      'Select a change-order or workspace branch for the new document',
    branchOptionalHelp:
      'Optional: Create on a workspace branch for private development',
    selectBranch: 'Select branch...',
    mainBranchDefault: 'Main branch (default)',
    branchRequiredNotice:
      'This design is under change control. New documents must be created on an ECO or workspace branch.',
    branchOptionalNotice:
      'No branch selected - document will be created on the main branch. Select a workspace branch for private development work.',
    namePlaceholder: 'Technical Specification',
    descriptionPlaceholder: 'Detailed description of the document...',
    fileSizeBytes: 'File Size (bytes)',
    updateDocument: 'Update Document',
    createDocument: 'Create Document',
  },
  'zh-CN': {
    designHelp: '此文档所属的设计空间',
    branchRequiredError: '请选择要创建此文档的分支',
    branchRequiredHelp: '为新文档选择工程变更单或工作区分支',
    branchOptionalHelp: '可选：在工作区分支上创建以进行私有开发',
    selectBranch: '选择分支...',
    mainBranchDefault: 'main 分支（默认）',
    branchRequiredNotice:
      '此设计空间处于变更控制下。新文档必须在工程变更单或工作区分支上创建。',
    branchOptionalNotice:
      '未选择分支 - 文档将创建在 main 分支上。如需私有开发，请选择工作区分支。',
    namePlaceholder: '技术规范',
    descriptionPlaceholder: '文档的详细描述...',
    fileSizeBytes: '文件大小（字节）',
    updateDocument: '更新文档',
    createDocument: '创建文档',
  },
} as const

export const documentForm_i18n_namespace = bundle(
  'documents.documentForm',
  messages,
)

declare global {
  interface I18nResources {
    'documents.documentForm': typeof messages.en
  }
}
