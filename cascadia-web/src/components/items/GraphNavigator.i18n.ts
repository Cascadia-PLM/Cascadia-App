// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadFailed: 'Failed to load graph data',
    relationshipGraph: 'Relationship Graph',
    mode: 'Mode',
    allRelationships: 'All relationships',
    outgoing: 'Uses (outgoing)',
    incoming: 'Where-used (incoming)',
    depth: 'Depth',
    levels: '{{count}} levels',
    level: '{{count}} level',
    relationshipTypes: 'Relationship Types:',
    showingTypes: 'Showing {{shown}} of {{total}} types',
    loading: 'Loading graph...',
    error: 'Error: {{error}}',
    noRelationships: 'No relationships found',
    subtitle_one: '{{items}} item, {{rels}} relationship',
    subtitle_other: '{{items}} items, {{rels}} relationships',
    showingSummary:
      'Showing {{items}} item and {{rels}} relationship ({{mode}}{{types}}up to {{depth}} deep)',
    showingSummaryItems_one: '{{count}} item',
    showingSummaryItems_other: '{{count}} items',
    showingSummaryRels_one: '{{count}} relationship',
    showingSummaryRels_other: '{{count}} relationships',
    whereUsedMode: 'where-used, ',
    usesMode: 'uses, ',
    typesPart: '{{shown}} of {{total}} types, ',
    depthPart_one: '{{count}} level',
    depthPart_other: '{{count}} levels',
    depthDeep: ' up to {{depth}} deep',
    definition: 'Definition',
    usage: 'Usage',
    definitionUsedByUsage: 'Definition used by usage',
    crossDesign: 'Cross-design',
    directionExample: 'a BOM line on an assembly points at the part it uses',
    zoomHelp:
      'Use mouse wheel to zoom, drag to pan. Click item numbers to navigate.',
  },
  'zh-CN': {
    loadFailed: '加载图谱数据失败',
    relationshipGraph: '关系图谱',
    mode: '模式',
    allRelationships: '全部关系',
    outgoing: '使用（出向）',
    incoming: '查询使用处（入向）',
    depth: '深度',
    levels: '{{count}} 层',
    level: '{{count}} 层',
    relationshipTypes: '关系类型：',
    showingTypes: '显示 {{total}} 种类型中的 {{shown}} 种',
    loading: '正在加载图谱...',
    error: '错误：{{error}}',
    noRelationships: '未找到关系',
    subtitle_one: '{{items}} 个对象，{{rels}} 条关系',
    subtitle_other: '{{items}} 个对象，{{rels}} 条关系',
    showingSummary:
      '显示 {{items}} 个对象和 {{rels}} 条关系（{{mode}}{{types}}最多 {{depth}} 层）',
    showingSummaryItems_one: '{{count}} 个对象',
    showingSummaryItems_other: '{{count}} 个对象',
    showingSummaryRels_one: '{{count}} 条关系',
    showingSummaryRels_other: '{{count}} 条关系',
    whereUsedMode: '查询使用处，',
    usesMode: '使用，',
    typesPart: '{{total}} 种类型中的 {{shown}} 种，',
    depthPart_one: '{{count}} 层',
    depthPart_other: '{{count}} 层',
    depthDeep: '最多 {{depth}} 层',
    definition: '定义',
    usage: '用法',
    definitionUsedByUsage: '用法引用的定义',
    crossDesign: '跨设计空间',
    directionExample: '装配上的物料清单行指向它所使用的零件',
    zoomHelp: '使用鼠标滚轮缩放，拖动平移。点击对象编号进行导航。',
  },
} as const

export const graphNavigator_i18n_namespace = bundle(
  'items.graphNavigator',
  messages,
)

declare global {
  interface I18nResources {
    'items.graphNavigator': typeof messages.en
  }
}
