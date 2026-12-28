// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    failedToAddParts: 'Failed to add parts to design',
    partialSuccess: 'Partial Success',
    partialSuccessDescription:
      'Added {{success}} part(s). {{failed}} failed to add. {{reasons}}',
    failedToAdd: 'failed to add',
    addPart: 'Add Part',
    newPart: 'New Part',
    addPartsToDesign: 'Add Parts to Design',
    chooseDescription:
      'Create a new part in {{design}}, or bring in one that already exists.',
    createDescriptionStep:
      'Created in {{design}}, at the top level of its structure.',
    usageCopyStep: 'Selected parts will be copied as usages in {{design}}.',
    referenceStep:
      'Selected parts will be linked as read-only references in {{design}}.',
    createDescription:
      'A new part, created in {{code}} and placed at the top level of its structure.',
    existingDescription:
      'Copy or reference a part from the standard library or another design.',
    usageCopy: 'Usage Copy',
    crossDesignRef: 'Cross-Design Reference',
    program: 'Program',
    allPrograms: 'All Programs',
    design: 'Design',
    allDesigns: 'All Designs',
    branch: 'Branch',
    allBranches: 'All Branches',
    searchParts: 'Search Parts',
    searchPlaceholder: 'Search by part number or name...',
    noParts: 'No parts found. Try a different search term.',
    assignedElsewhere: 'Assigned elsewhere',
    suffixItemNumbers: 'Suffix item numbers with design code',
    crossDesignInfo:
      'Referenced parts appear read-only in the BOM tree. You can later \u201cpull in\u201d a reference to convert it to a full usage copy.',
    addCount: 'Add ({{count}})',
  },
  'zh-CN': {
    failedToAddParts: '将零件添加到设计空间失败',
    partialSuccess: '部分成功',
    partialSuccessDescription:
      '已添加 {{success}} 个零件，{{failed}} 个添加失败。{{reasons}}',
    failedToAdd: '添加失败',
    addPart: '添加零件',
    newPart: '新零件',
    addPartsToDesign: '向设计空间添加零件',
    chooseDescription: '在 {{design}} 中创建新零件，或引入已有零件。',
    createDescriptionStep: '在 {{design}} 中创建，位于其结构顶层。',
    usageCopyStep: '所选零件将作为用法副本复制到 {{design}} 中。',
    referenceStep: '所选零件将作为只读引用链接到 {{design}} 中。',
    createDescription: '在 {{code}} 中创建的新零件，放置在结构顶层。',
    existingDescription: '从标准库或其他设计空间复制或引用零件。',
    usageCopy: '用法副本',
    crossDesignRef: '跨设计空间引用',
    program: '项目',
    allPrograms: '全部项目',
    design: '设计空间',
    allDesigns: '全部设计空间',
    branch: '分支',
    allBranches: '全部分支',
    searchParts: '搜索零件',
    searchPlaceholder: '按零件编号或名称搜索...',
    noParts: '未找到零件。请尝试其他搜索词。',
    assignedElsewhere: '已分配到其他位置',
    suffixItemNumbers: '在对象编号后附加设计空间编码',
    crossDesignInfo:
      '引用的零件在物料清单树中显示为只读。之后可以“拉入”引用，将其转换为完整的用法副本。',
    addCount: '添加 {{count}}',
  },
} as const

export const addPartToDesignDialog_i18n_namespace = bundle(
  'designs.addPartToDesignDialog',
  messages,
)

declare global {
  interface I18nResources {
    'designs.addPartToDesignDialog': typeof messages.en
  }
}
