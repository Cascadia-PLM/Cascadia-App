// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    failedAddBom: 'Failed to add BOM relationship',
    addBomChild: 'Add BOM Child',
    description:
      'Add a child part to {{parent}} in {{design}} through this ECO',
    bomChangeViaEco: 'BOM Change via ECO',
    bomChangeNotice:
      "This BOM change will be tracked by the ECO. The child part will not be automatically added as an affected item - only the parent's BOM is being modified.",
    noPartsFound: 'No parts found matching "{{query}}"',
    quantityInvalid: 'A BOM line needs a decimal quantity, e.g. 4 or 2.5',
    thisDesign: 'This Design',
    searchParts: 'Search Parts',
    searchByPartNumberOrName: 'Search by part number or name...',
    typeAtLeast2: 'Type at least 2 characters to search',
    findNumber: 'Find Number',
    addToBom: 'Add to BOM',
  },
  'zh-CN': {
    failedAddBom: '添加物料清单关系失败',
    addBomChild: '添加物料清单子项',
    description: '通过此工程变更单在 {{design}} 中为 {{parent}} 添加子零件',
    bomChangeViaEco: '通过工程变更单变更物料清单',
    bomChangeNotice:
      '此物料清单变更将由工程变更单跟踪。子零件不会自动添加为受影响对象——仅修改父项的物料清单。',
    noPartsFound: '未找到匹配“{{query}}”的零件',
    quantityInvalid: '物料清单行需要数量，例如 4 或 2.5',
    thisDesign: '此设计空间',
    searchParts: '搜索零件',
    searchByPartNumberOrName: '按零件编号或名称搜索...',
    typeAtLeast2: '输入至少 2 个字符后开始搜索',
    findNumber: '查找编号',
    addToBom: '添加到物料清单',
  },
} as const

export const addBomChildToChangeOrderDialog_i18n_namespace = bundle(
  'changeOrders.addBomChildToChangeOrderDialog',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.addBomChildToChangeOrderDialog': typeof messages.en
  }
}
