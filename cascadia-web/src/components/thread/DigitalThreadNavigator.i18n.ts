// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    digitalThread: 'Digital Thread',
    upstream: 'Upstream:',
    downstream: 'Downstream:',
    bomDepth: 'BOM Depth:',
    verticalLayout: 'Vertical layout',
    horizontalLayout: 'Horizontal layout',
    loadingThread: 'Loading digital thread...',
    noRelationships: 'No thread relationships found for this item.',
    subtitle: '{{items}} items, {{relationships}} relationships',
    subtitle_one: '{{items}} item, {{relationships}} relationship',
    subtitle_other: '{{items}} items, {{relationships}} relationships',
    legendRequirements: 'Requirements',
    legendValidation: 'Validation (Tests)',
    legendEngineering: 'Engineering (EBOM)',
    legendManufacturing: 'Manufacturing (MBOM)',
    legendPhysical: 'Physical (As-Built)',
    mbomCoverage: 'MBOM Coverage: {{value}}%',
    reqCoverage: 'Req Coverage: {{value}}%',
    testCoverage: 'Test Coverage: {{value}}%',
    engineeringCount: '{{count}} engineering',
    manufacturingCount: '{{count}} manufacturing',
    physicalCount: '{{count}} physical',
    requirementCount: '{{count}} requirement',
    testCount: '{{count}} test',
    listSeparator: ', ',
    showing:
      'Showing {{summary}} items. Dashed lines indicate cross-domain links.',
    usageHelp:
      'Use mouse wheel to zoom, drag to pan. Click item numbers to navigate. Use the +/− buttons on a node to expand or collapse its neighbors.',
  },
  'zh-CN': {
    digitalThread: '数字主线',
    upstream: '上游：',
    downstream: '下游：',
    bomDepth: '物料清单深度：',
    verticalLayout: '纵向布局',
    horizontalLayout: '横向布局',
    loadingThread: '正在加载数字主线...',
    noRelationships: '未找到此对象的数字主线关系。',
    subtitle: '{{items}} 个对象，{{relationships}} 条关系',
    subtitle_one: '{{items}} 个对象，{{relationships}} 条关系',
    subtitle_other: '{{items}} 个对象，{{relationships}} 条关系',
    legendRequirements: '需求',
    legendValidation: '验证（测试）',
    legendEngineering: '工程（EBOM）',
    legendManufacturing: '制造（MBOM）',
    legendPhysical: '实物（实际制造）',
    mbomCoverage: '制造物料清单覆盖率：{{value}}%',
    reqCoverage: '需求覆盖率：{{value}}%',
    testCoverage: '测试覆盖率：{{value}}%',
    engineeringCount: '{{count}} 个工程对象',
    manufacturingCount: '{{count}} 个制造对象',
    physicalCount: '{{count}} 个实物对象',
    requirementCount: '{{count}} 个需求',
    testCount: '{{count}} 个测试',
    listSeparator: '、',
    showing: '显示 {{summary}} 个项目。虚线表示跨领域链接。',
    usageHelp:
      '使用鼠标滚轮缩放，拖动平移。点击对象编号进行导航。使用节点上的 +/− 按钮展开或折叠其相邻对象。',
  },
} as const

export const digitalThreadNavigator_i18n_namespace = bundle(
  'thread.digitalThreadNavigator',
  messages,
)

declare global {
  interface I18nResources {
    'thread.digitalThreadNavigator': typeof messages.en
  }
}
