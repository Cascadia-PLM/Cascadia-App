// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    revision: 'Revision {{revision}}',
    notBomPart: 'not a BOM part',
    noMatchingPart: 'no matching part',
    clickToSelect: 'Click a part to select it',
    openInNewTab: 'Open in new tab',
    markedNotBom: 'Marked as not a BOM part',
    noMatchingInBom: 'No matching part in this BOM',
    linkDifferent: 'Link to a different part…',
    linkPart: 'Link to a part…',
    copyPartNumber: 'Copy part number',
    copyCadName: 'Copy CAD node name',
    showOnly: 'Show only this part',
    hidePart: 'Hide this part',
  },
  'zh-CN': {
    revision: '修订 {{revision}}',
    notBomPart: '非物料清单零件',
    noMatchingPart: '无匹配零件',
    clickToSelect: '点击零件以选择',
    openInNewTab: '在新标签页打开',
    markedNotBom: '标记为非物料清单零件',
    noMatchingInBom: '此物料清单中无匹配零件',
    linkDifferent: '链接到其他零件...',
    linkPart: '链接到零件...',
    copyPartNumber: '复制零件编号',
    copyCadName: '复制 CAD 节点名',
    showOnly: '仅显示此零件',
    hidePart: '隐藏此零件',
  },
} as const

export const cadSelectionOverlay_i18n_namespace = bundle(
  'parts.cadSelectionOverlay',
  messages,
)

declare global {
  interface I18nResources {
    'parts.cadSelectionOverlay': typeof messages.en
  }
}
