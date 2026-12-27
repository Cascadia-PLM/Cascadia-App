// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    createBaseline: 'Create Baseline',
    title: 'Baselines & Tags',
    count_one: '{{count}} baseline created',
    count_other: '{{count}} baselines created',
    created: 'Created',
    viewAtBaseline: 'View at this baseline',
    compareToAnother: 'Compare to another baseline',
    exportComingSoon: 'Export BOM — coming soon',
    noBaselines:
      'No baselines or tags created yet. Create a baseline to capture the current configuration.',
    compareTitle: 'Compare Baselines',
    compareDescription: 'Compare two baselines to see what changed',
    fromBaseline: 'From baseline',
    fromBaselinePlaceholder: 'From baseline...',
    to: 'to',
    toBaseline: 'To baseline',
    toBaselinePlaceholder: 'To baseline...',
    compareComingSoon: 'Baseline comparison — coming soon',
    comingSoon: 'Coming soon',
  },
  'zh-CN': {
    createBaseline: '创建基线',
    title: '基线与标签',
    count_one: '已创建 {{count}} 个基线',
    count_other: '已创建 {{count}} 个基线',
    created: '创建时间',
    viewAtBaseline: '在此基线查看',
    compareToAnother: '与另一基线比较',
    exportComingSoon: '导出物料清单 — 即将推出',
    noBaselines: '尚未创建基线或标签。创建一个基线以记录当前配置。',
    compareTitle: '比较基线',
    compareDescription: '比较两个基线以查看变更内容',
    fromBaseline: '源基线',
    fromBaselinePlaceholder: '源基线...',
    to: '至',
    toBaseline: '目标基线',
    toBaselinePlaceholder: '目标基线...',
    compareComingSoon: '基线比较 — 即将推出',
    comingSoon: '即将推出',
  },
} as const

export const baselinesTab_i18n_namespace = bundle(
  'designs.baselinesTab',
  messages,
)

declare global {
  interface I18nResources {
    'designs.baselinesTab': typeof messages.en
  }
}
