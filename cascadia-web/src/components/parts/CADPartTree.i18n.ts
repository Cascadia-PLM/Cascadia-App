// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    partStructure: 'Part structure',
    selectable_one: '{{count}} selectable part',
    selectable_other: '{{count}} selectable parts',
    noStructure: 'No part structure in this model',
    closePartTree: 'Close part tree',
    filterPlaceholder: 'Filter by name, number or path…',
    filterParts: 'Filter parts',
    matchingRows: '{{count}} matching rows',
    noAssemblies: 'No assemblies',
    assemblyCount_one: '{{count}} assembly',
    assemblyCount_other: '{{count}} assemblies',
    only: 'Only',
    partStructureTree: 'Part structure tree',
    noMatch: 'No parts match “{{query}}”.',
    hiddenPart: 'Hidden part',
    showOnlyThis: 'Show only this part',
    hideThis: 'Hide this part',
    linked: 'linked',
    noMatchingPart: 'No matching part',
    notBomPart: 'not a BOM part',
  },
  'zh-CN': {
    partStructure: '零件结构',
    selectable_one: '{{count}} 个可选零件',
    selectable_other: '{{count}} 个可选零件',
    noStructure: '此模型中没有零件结构',
    closePartTree: '关闭零件树',
    filterPlaceholder: '按名称、编号或路径筛选...',
    filterParts: '筛选零件',
    matchingRows: '{{count}} 个匹配行',
    noAssemblies: '无装配',
    assemblyCount_one: '{{count}} 个装配',
    assemblyCount_other: '{{count}} 个装配',
    only: '仅此',
    partStructureTree: '零件结构树',
    noMatch: '没有匹配“{{query}}”的零件。',
    hiddenPart: '已隐藏零件',
    showOnlyThis: '仅显示此零件',
    hideThis: '隐藏此零件',
    linked: '已链接',
    noMatchingPart: '无匹配零件',
    notBomPart: '非物料清单零件',
  },
} as const

export const cadPartTree_i18n_namespace = bundle('parts.cadPartTree', messages)

declare global {
  interface I18nResources {
    'parts.cadPartTree': typeof messages.en
  }
}
