// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    notTracked: 'Not tracked',
    lotTracked: 'Lot tracked',
    serialTracked: 'Serial tracked',
    revision: 'Revision',
    state: 'State',
    tracking: 'Tracking',
    material: 'Material',
    weight: 'Weight',
    cost: 'Cost',
    leadTime: 'Lead time',
    days: '{{count}} days',
    created: 'Created',
    lastModified: 'Last modified',
  },
  'zh-CN': {
    notTracked: '不追踪',
    lotTracked: '批次追踪',
    serialTracked: '序列号追踪',
    revision: '修订',
    state: '状态',
    tracking: '追踪',
    material: '材料',
    weight: '重量',
    cost: '成本',
    leadTime: '提前期',
    days: '{{count}} 天',
    created: '创建时间',
    lastModified: '最后修改',
  },
} as const

export const partPropertiesPanel_i18n_namespace = bundle(
  'parts.propertiesPanel',
  messages,
)

declare global {
  interface I18nResources {
    'parts.propertiesPanel': typeof messages.en
  }
}
