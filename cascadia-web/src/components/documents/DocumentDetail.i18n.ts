// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    cannotEditItem: 'Cannot edit item',
    checkedOutBy: 'Checked out by {{user}}',
    cannotEditHistorical: 'Cannot edit historical versions',
    mainProtected:
      'This design has released items, so main is protected. Switch to an ECO or workspace branch to edit this item.',
    editingUnavailable: 'Editing not available in this context',
    backToDocuments: 'Back to documents',
    createNewDocument: 'Create New Document',
    newDocument: 'New Document',
    checkedOutByYou: 'Checked out by you',
    createSummary: 'Enter the details for the new document',
    revisionWithName: 'Revision {{revision}} · {{name}}',
    unnamed: 'Unnamed',
    createDocument: 'Create Document',
    protectedDeleteHint:
      'This document is protected on main. Use a change order to remove it.',
    unavailableInContext: 'Not available in this context',
    overviewDescription: 'General information about this document',
    documentNamePlaceholder: 'Document name',
    descriptionPlaceholder: 'Enter a description...',
    fileInformation: 'File Information',
    fileInformationDescription: 'Details about the attached file',
    fileId: 'File ID',
    noDescription: 'No description has been written yet.',
    uploadedTitle: 'File uploaded',
    uploadedDescription: 'File has been uploaded successfully',
    uploadFailed: 'Upload failed',
    identifiers: 'Identifiers',
    documentId: 'Document ID',
    galleryDescription:
      'Images attached to this document — click one to view it full size',
    saveFirstForRelationships:
      'Save the document first to manage relationships',
    itemLabelDocument: 'document',
  },
  'zh-CN': {
    cannotEditItem: '无法编辑对象',
    checkedOutBy: '已由 {{user}} 检出',
    cannotEditHistorical: '无法编辑历史版本',
    mainProtected:
      '此设计空间已有发布对象，因此 main 受保护。请切换到工程变更单或工作区分支来编辑此对象。',
    editingUnavailable: '此上下文中不可编辑',
    backToDocuments: '返回文档列表',
    createNewDocument: '创建新文档',
    newDocument: '新文档',
    checkedOutByYou: '已由您检出',
    createSummary: '输入新文档的详细信息',
    revisionWithName: '修订 {{revision}} · {{name}}',
    unnamed: '未命名',
    createDocument: '创建文档',
    protectedDeleteHint: '此文档在 main 上受保护。请使用工程变更单将其移除。',
    unavailableInContext: '此上下文中不可用',
    overviewDescription: '此文档的一般信息',
    documentNamePlaceholder: '文档名称',
    descriptionPlaceholder: '输入描述...',
    fileInformation: '文件信息',
    fileInformationDescription: '附加文件的详细信息',
    fileId: '文件 ID',
    noDescription: '尚未填写描述。',
    uploadedTitle: '文件已上传',
    uploadedDescription: '文件上传成功',
    uploadFailed: '上传失败',
    identifiers: '标识符',
    documentId: '文档 ID',
    galleryDescription: '附加到此文档的图片 — 点击查看大图',
    saveFirstForRelationships: '请先保存文档以管理关系',
    itemLabelDocument: '文档',
  },
} as const

export const documentDetail_i18n_namespace = bundle(
  'documents.documentDetail',
  messages,
)

declare global {
  interface I18nResources {
    'documents.documentDetail': typeof messages.en
  }
}
