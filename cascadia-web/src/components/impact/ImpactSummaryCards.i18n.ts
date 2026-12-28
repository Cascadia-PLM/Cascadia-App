// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    impactOverview: 'Impact Overview',
    totalImpacted: 'Total Impacted',
    crossDesign: 'Cross-Design',
    severityDistribution: 'Severity Distribution',
    recommendations: 'Recommendations',
    itemImpacted_one: 'item impacted',
    itemImpacted_other: 'items impacted',
  },
  'zh-CN': {
    impactOverview: '影响概览',
    totalImpacted: '受影响总数',
    crossDesign: '跨设计空间',
    severityDistribution: '严重程度分布',
    recommendations: '建议',
    itemImpacted_one: '个对象受影响',
    itemImpacted_other: '个对象受影响',
  },
} as const

export const impactSummaryCards_i18n_namespace = bundle(
  'impact.impactSummaryCards',
  messages,
)

declare global {
  interface I18nResources {
    'impact.impactSummaryCards': typeof messages.en
  }
}
