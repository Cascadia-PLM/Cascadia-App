// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    item: 'Item',
    execution: 'Execution',
    qty: 'Qty',
    findNumber: 'Find #',
    option: 'Option',
    revision: 'Revision',
    state: 'State',
    fixed: 'fixed',
    linkedParts: 'Linked parts',
    pdmTree: 'PDM BOM tree for this item',
    noLinkedParts: 'No linked parts in this BOM tree',
    cadStructure: 'CAD structure',
    drawing: 'Drawing',
    drawingFile: 'Drawing file',
    caption:
      'Parts as the drawing names them. Linked PDM items stay in the BOM tree above; matching drawing rows to PDM items arrives in a follow-up.',
    loadingCad: 'Loading CAD structure…',
    cadError: 'Could not load the CAD structure for this file.',
    cadAbsent: 'No CAD structure has been sent for this drawing yet.',
    noBom: 'No BOM structure found',
    addBomRelationships: 'Add BOM relationships to see the hierarchy',
    showingHierarchy: 'Showing BOM hierarchy with direct children',
    exportCsv: 'Export CSV',
  },
  'zh-CN': {
    item: '对象',
    execution: '执行版本',
    qty: '数量',
    findNumber: '查找编号',
    option: '选项',
    revision: '修订',
    state: '状态',
    fixed: '固定',
    linkedParts: '已链接零件',
    pdmTree: '此对象的 PDM 物料清单树',
    noLinkedParts: '此物料清单树中没有已链接零件',
    cadStructure: 'CAD 文件结构',
    drawing: '图纸',
    drawingFile: '图纸文件',
    caption:
      '图纸中列出的零件。已链接的 PDM 对象仍保留在上方的物料清单树中；图纸行与 PDM 对象的匹配将在后续版本提供。',
    loadingCad: '加载 CAD 文件结构中...',
    cadError: '无法加载此文件的 CAD 文件结构。',
    cadAbsent: '尚未收到此图纸的 CAD 文件结构。',
    noBom: '未找到物料清单结构',
    addBomRelationships: '添加物料清单关系以查看层级',
    showingHierarchy: '显示包含直接子项的物料清单层级',
    exportCsv: '导出 CSV',
  },
} as const

export const bomView_i18n_namespace = bundle('items.bomView', messages)

declare global {
  interface I18nResources {
    'items.bomView': typeof messages.en
  }
}
