// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    imageAttached_one: 'The image will be attached when you save.',
    imageAttached_other: 'The images will be attached when you save.',
    cannotEditItem: 'Cannot edit item',
    deleteCancel: 'Cancel',
    checkedOutBy: 'Checked out by {{name}}',
    cannotEditHistorical: 'Cannot edit historical versions',
    mainProtected:
      'This design has released items, so main is protected. Switch to an ECO or workspace branch to edit this item.',
    editingUnavailable: 'Editing not available in this context',
    backToParts: 'Back to parts',
    createNewPart: 'Create New Part',
    newPart: 'New Part',
    configurable: 'Configurable',
    configurableTitle:
      'This part has option families; its BOM lines can carry option conditions',
    familyVariantTitle: 'Product family and independently revisioned variant',
    checkedOutByYou: 'Checked out by you',
    newPartSummary: 'Enter the details for the new part',
    revisionSummary: 'Revision {{revision}} · {{name}}',
    unnamed: 'Unnamed',
    createPart: 'Create Part',
    saveChanges: 'Save Changes',
    impactAnalysis: 'Impact Analysis',
    protectedDeleteHint:
      'This part is protected on main. Use a change order to remove it.',
    unavailableInContext: 'Not available in this context',
    gallery: 'Gallery',
    drawings: 'Drawings',
    relationships: 'Relationships',
    variants: 'Variants',
    sources: 'Sources',
    history: 'History',
    overview: 'Overview',
    overviewDescription: 'General information about this part',
    itemNumber: 'Item Number',
    revision: 'Revision',
    namePlaceholder: 'Part name',
    descriptionPlaceholder: 'Enter a description...',
    fileUploadedTitle: 'File uploaded',
    fileUploadedDescription: 'File has been uploaded successfully',
    uploadFailed: 'Upload failed',
    galleryDescription:
      'Images attached to this part — click one to view it full size',
    drawingsDescription:
      'PDF drawings attached to this part — click one to preview',
    noDrawings: 'No drawing PDFs yet',
    noDrawingsDescription:
      'Attach a PDF and set its category to Drawing to show it here.',
    failedToLoadTab: 'Failed to load {{tab}}',
  },
  'zh-CN': {
    imageAttached_one: '保存时将附加该图片。',
    imageAttached_other: '保存时将附加这些图片。',
    cannotEditItem: '无法编辑对象',
    deleteCancel: '取消',
    checkedOutBy: '已由 {{name}} 检出',
    cannotEditHistorical: '无法编辑历史版本',
    mainProtected:
      '此设计空间已有发布对象，因此 main 受保护。请切换到工程变更单或工作区分支来编辑此对象。',
    editingUnavailable: '此上下文中不可编辑',
    backToParts: '返回零件列表',
    createNewPart: '创建新零件',
    newPart: '新零件',
    configurable: '可配置',
    configurableTitle: '此零件具有选项类别；其物料清单行可携带选项条件',
    familyVariantTitle: '产品族和独立修订的变体',
    checkedOutByYou: '已由您检出',
    newPartSummary: '输入新零件的详细信息',
    revisionSummary: '修订 {{revision}} · {{name}}',
    unnamed: '未命名',
    createPart: '创建零件',
    saveChanges: '保存更改',
    impactAnalysis: '影响分析',
    protectedDeleteHint: '此零件在 main 上受保护。请使用工程变更单将其移除。',
    unavailableInContext: '此上下文中不可用',
    gallery: '图库',
    drawings: '图纸',
    relationships: '关系',
    variants: '变体',
    sources: '来源',
    history: '历史',
    overview: '概览',
    overviewDescription: '此零件的一般信息',
    itemNumber: '对象编号',
    revision: '修订',
    namePlaceholder: '零件名称',
    descriptionPlaceholder: '输入描述...',
    fileUploadedTitle: '文件已上传',
    fileUploadedDescription: '文件上传成功',
    uploadFailed: '上传失败',
    galleryDescription: '附加到此零件的图片 — 点击查看大图',
    drawingsDescription: '附加到此零件的 PDF 图纸 — 点击预览',
    noDrawings: '暂无图纸 PDF',
    noDrawingsDescription: '附加 PDF 并将其类别设置为图纸以显示在此处。',
    failedToLoadTab: '加载{{tab}}失败',
  },
} as const

export const partDetail_i18n_namespace = bundle('parts.detail', messages)

declare global {
  interface I18nResources {
    'parts.detail': typeof messages.en
  }
}
