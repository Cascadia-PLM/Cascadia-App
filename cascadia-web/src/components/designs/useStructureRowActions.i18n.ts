// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    removeFromStructureFailed: 'Failed to remove from structure',
    addToStructureFailed: 'Failed to add to structure',
    partDeletedTitle: 'Part deleted',
    partDeletedDescription: '{{number}} has been deleted',
    deletePartFailed: 'Failed to delete part',
    removeReferenceFailed: 'Failed to remove reference',
    removeFromStructureTitle: 'Remove from Structure',
    removeFromStructureDescription:
      'Are you sure you want to remove {{number}} from the design structure? The part will move to Non-Structure Items but will still belong to this design.',
    addToStructureTitle: 'Add to Structure',
    addToStructureDescription:
      'Add {{number}} to the design structure as a top-level part?',
    deletePartTitle: 'Delete Part',
    deletePartDescription:
      'Permanently delete {{number}} from {{design}}? Assemblies that use it lose that BOM line, and parts under it stay in the design. This cannot be undone.',
    removeReferenceTitle: 'Remove Reference',
    removeReferenceDescription:
      'Remove the reference to {{number}} from {{design}}? The part stays in {{home}}; only this design\u2019s link to it is removed.',
    itsOwnDesign: 'its own design',
    viewInHomeDesign: 'View in Home Design',
    pullInAsUsageCopy: 'Pull In as Usage Copy',
    addChild: 'Add Child',
    removeReference: 'Remove Reference',
    actionsFor: 'Actions for {{number}}',
  },
  'zh-CN': {
    removeFromStructureFailed: '从结构移除失败',
    addToStructureFailed: '添加到结构失败',
    partDeletedTitle: '零件已删除',
    partDeletedDescription: '{{number}} 已删除',
    deletePartFailed: '删除零件失败',
    removeReferenceFailed: '移除引用失败',
    removeFromStructureTitle: '从结构移除',
    removeFromStructureDescription:
      '确定要从设计结构中移除 {{number}} 吗？该零件将移至非结构对象，但仍属于此设计空间。',
    addToStructureTitle: '添加到结构',
    addToStructureDescription: '将 {{number}} 作为顶层零件添加到设计结构？',
    deletePartTitle: '删除零件',
    deletePartDescription:
      '从 {{design}} 中永久删除 {{number}}？使用它的装配将丢失该物料清单行，其下的零件仍保留在设计空间中。此操作无法撤销。',
    removeReferenceTitle: '移除引用',
    removeReferenceDescription:
      '从 {{design}} 中移除对 {{number}} 的引用？该零件仍保留在 {{home}} 中；仅移除此设计空间对它的链接。',
    itsOwnDesign: '其所属设计空间',
    viewInHomeDesign: '在所属设计空间中查看',
    pullInAsUsageCopy: '拉入为用法副本',
    addChild: '添加子零件',
    removeReference: '移除引用',
    actionsFor: '{{number}} 的操作',
  },
} as const

export const useStructureRowActions_i18n_namespace = bundle(
  'designs.structureRowActions',
  messages,
)

declare global {
  interface I18nResources {
    'designs.structureRowActions': typeof messages.en
  }
}
