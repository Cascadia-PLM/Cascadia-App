// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    changeTypeRevisionDescription: 'Creating a new revision of this item',
    changeTypeObsolescenceLabel: 'Obsolescence',
    changeTypeObsolescenceDescription: 'Making this item obsolete',
    changeTypeBomRemovalLabel: 'BOM Removal',
    changeTypeBomRemovalDescription: 'Removing this item from assemblies',
    changeTypeSpecificationLabel: 'Specification Change',
    changeTypeSpecificationDescription:
      'Changing specifications or requirements',
    directionDownstreamDescription: 'Find items that depend on this item',
    directionUpstreamDescription: 'Find items that this item depends on',
    directionBothDescription: 'Analyze full impact in both directions',
    dialogTitle: 'Impact Analysis',
    dialogDescription:
      'Analyze the potential impact of changes to {{itemNumber}}',
    changeTypeQuestion: 'What type of change are you considering?',
    directionQuestion: 'Which direction should we analyze?',
    maximumDepth: 'Maximum Depth',
    levelsCount: '{{count}} levels',
    rangeDirect: '1 (direct only)',
    rangeFull: '10 (full depth)',
    includeDomains: 'Include Domains',
    selectAtLeastOneDomain: 'Select at least one domain',
    analysisFailed: 'Analysis failed',
    analyzingImpact: 'Analyzing impact...',
    traversingDepth: 'Traversing relationships up to {{depth}} levels deep',
    impactedItems: 'Impacted Items',
    analyzeImpact: 'Analyze Impact',
    reconfigure: 'Reconfigure',
    createEco: 'Create ECO',
  },
  'zh-CN': {
    changeTypeRevisionDescription: '创建此对象的新修订',
    changeTypeObsolescenceLabel: '废弃',
    changeTypeObsolescenceDescription: '使此对象废弃',
    changeTypeBomRemovalLabel: '从物料清单移除',
    changeTypeBomRemovalDescription: '从装配中移除此对象',
    changeTypeSpecificationLabel: '规范变更',
    changeTypeSpecificationDescription: '更改规范或要求',
    directionDownstreamDescription: '查找依赖此对象的对象',
    directionUpstreamDescription: '查找此对象依赖的对象',
    directionBothDescription: '分析两个方向的完整影响',
    dialogTitle: '影响分析',
    dialogDescription: '分析对 {{itemNumber}} 的变更可能造成的影响',
    changeTypeQuestion: '你正在考虑哪种类型的变更？',
    directionQuestion: '我们应该分析哪个方向？',
    maximumDepth: '最大层级',
    levelsCount: '{{count}} 层',
    rangeDirect: '1（仅直接关联）',
    rangeFull: '10（完整深度）',
    includeDomains: '包含领域',
    selectAtLeastOneDomain: '至少选择一个领域',
    analysisFailed: '分析失败',
    analyzingImpact: '正在分析影响...',
    traversingDepth: '正在遍历关系，深度最多 {{depth}} 层',
    impactedItems: '受影响对象',
    analyzeImpact: '分析影响',
    reconfigure: '重新配置',
    createEco: '创建工程变更单',
  },
} as const

export const impactAnalysisDialog_i18n_namespace = bundle(
  'impact.impactAnalysisDialog',
  messages,
)

declare global {
  interface I18nResources {
    'impact.impactAnalysisDialog': typeof messages.en
  }
}
