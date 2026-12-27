// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    addFailed: 'Failed to add part to structure',
    thisDesign: 'This Design',
    addChildPart: 'Add Child Part',
    newChildPart: 'New Child Part',
    addPartToBom: 'Add Part to BOM',
    chooseDescription:
      'Create a new part under {{parent}}, or add one that already exists.',
    createDescription: 'Created in {{design}} and placed under {{parent}}.',
    existingDescription: 'Add a child part to {{parent}} in {{design}}',
    createChoice:
      'A new part, created in {{design}} and placed under {{parent}}.',
    existingChoice:
      'A part from this design or the standard library, placed under {{parent}}.',
    source: 'Source',
    searchParts: 'Search Parts',
    searchPlaceholder: 'Search by part number or name...',
    typeAtLeast2: 'Type at least 2 characters to search',
    noPartsMatching: 'No parts found matching "{{query}}"',
    quantity: 'Quantity',
    findNumber: 'Find Number',
    targetExecution: 'Target execution (optional)',
    unspecified: 'Unspecified',
    targetExecutionHelp:
      'Pins this BOM line to an execution of the selected Part revision.',
    addToBom: 'Add to BOM',
  },
  'zh-CN': {
    addFailed: '无法将零件添加到结构',
    thisDesign: '此设计空间',
    addChildPart: '添加子零件',
    newChildPart: '新子零件',
    addPartToBom: '向物料清单添加零件',
    chooseDescription: '在 {{parent}} 下新建零件，或选择已有零件。',
    createDescription: '在 {{design}} 中新建零件，并置于 {{parent}} 下。',
    existingDescription: '在 {{design}} 中为 {{parent}} 添加子零件',
    createChoice: '在 {{design}} 中新建零件，并置于 {{parent}} 下。',
    existingChoice: '从此设计空间或标准库中选择零件，置于 {{parent}} 下。',
    source: '来源',
    searchParts: '搜索零件',
    searchPlaceholder: '按零件编号或名称搜索...',
    typeAtLeast2: '输入至少 2 个字符后开始搜索',
    noPartsMatching: '未找到匹配“{{query}}”的零件',
    quantity: '数量',
    findNumber: '查找编号',
    targetExecution: '目标执行版本（可选）',
    unspecified: '未指定',
    targetExecutionHelp: '将该物料清单行绑定到所选零件版本的一个执行版本。',
    addToBom: '添加到物料清单',
  },
} as const

export const addPartToStructureDialog_i18n_namespace = bundle(
  'designs.addPartToStructureDialog',
  messages,
)

declare global {
  interface I18nResources {
    'designs.addPartToStructureDialog': typeof messages.en
  }
}
