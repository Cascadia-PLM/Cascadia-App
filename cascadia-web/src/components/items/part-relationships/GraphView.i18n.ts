// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    mode: 'Mode',
    depth: 'Depth',
    allRelationships: 'All relationships',
    outgoing: 'Uses (outgoing)',
    incoming: 'Where-used (incoming)',
    thisOnly: 'This item only',
    levels: '{{count}} levels',
    relationshipTypes: 'Relationship Types:',
    loading: 'Loading graph...',
    noRelationships: 'No relationships found',
    relationshipGraph: 'Relationship Graph',
    subtitle: '{{items}} item(s), {{rels}} relationship(s)',
    showing: 'Showing {{items}} item(s) and {{rels}} relationship(s)',
    directionExample: 'a BOM line on an assembly points at the part it uses',
    zoomHelp:
      'Use mouse wheel to zoom, drag to pan. Click item numbers to navigate. Click +/- buttons to expand or collapse neighbors — attached files appear below their item when it is expanded downstream. Drag edge labels to reposition, double-click to reset.',
  },
  'zh-CN': {
    mode: '模式',
    depth: '深度',
    allRelationships: '全部关系',
    outgoing: '使用（出向）',
    incoming: '查询使用处（入向）',
    thisOnly: '仅此对象',
    levels: '{{count}} 层',
    relationshipTypes: '关系类型：',
    loading: '正在加载图谱...',
    noRelationships: '未找到关系',
    relationshipGraph: '关系图谱',
    subtitle: '{{items}} 个对象，{{rels}} 条关系',
    showing: '显示 {{items}} 个对象和 {{rels}} 条关系',
    directionExample: '装配上的物料清单行指向它所使用的零件',
    zoomHelp:
      '使用鼠标滚轮缩放，拖动平移。点击对象编号进行导航。点击 +/- 按钮展开或折叠相邻项 — 当对象向下游展开时，附加文件显示在其下方。拖动边标签可重新定位，双击可重置。',
  },
} as const

export const relationshipGraphView_i18n_namespace = bundle(
  'items.relationshipGraphView',
  messages,
)

declare global {
  interface I18nResources {
    'items.relationshipGraphView': typeof messages.en
  }
}
