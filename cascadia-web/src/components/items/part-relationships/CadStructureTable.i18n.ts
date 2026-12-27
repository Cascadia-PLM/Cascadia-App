// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    external: 'External',
    library: 'Library',
    local: 'Local',
    class: 'Class',
    qty: 'Qty',
    cadName: 'CAD name',
    line: 'Line',
    itemNumber: 'Item #',
    itemName: 'Item name',
    rows_one: '{{count}} row from the drawing',
    rows_other: '{{count}} rows from the drawing',
    columns: 'Columns',
    showColumns: 'Show columns',
    noBomRows: 'This drawing has no BOM rows',
  },
  'zh-CN': {
    external: '外部',
    library: '库',
    local: '本地',
    class: '分类',
    qty: '数量',
    cadName: 'CAD 节点名',
    line: '行',
    itemNumber: '对象编号',
    itemName: '对象名称',
    rows_one: '来自图纸的 {{count}} 行',
    rows_other: '来自图纸的 {{count}} 行',
    columns: '列',
    showColumns: '显示列',
    noBomRows: '此图纸没有物料清单行',
  },
} as const

export const cadStructureTable_i18n_namespace = bundle(
  'items.cadStructureTable',
  messages,
)

declare global {
  interface I18nResources {
    'items.cadStructureTable': typeof messages.en
  }
}
