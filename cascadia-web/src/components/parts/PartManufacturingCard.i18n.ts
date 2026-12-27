// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    notTracked: 'Not tracked',
    lotTracked: 'Lot tracked',
    serialTracked: 'Serial tracked',
    manufacture: 'Manufacture',
    purchase: 'Purchase',
    software: 'Software',
    phantom: 'Phantom',
    title: 'Manufacturing Details',
    description: 'Production and sourcing information',
    tracking: 'Tracking',
    material: 'Material',
    materialPlaceholder: 'e.g., Aluminum 6061',
    weight: 'Weight',
    cost: 'Cost',
    leadTime: 'Lead Time',
    days: 'days',
  },
  'zh-CN': {
    notTracked: '不追踪',
    lotTracked: '批次追踪',
    serialTracked: '序列号追踪',
    manufacture: '自制',
    purchase: '采购',
    software: '软件',
    phantom: '虚拟件',
    title: '制造详情',
    description: '生产和采购信息',
    tracking: '追踪',
    material: '材料',
    materialPlaceholder: '例如：6061 铝',
    weight: '重量',
    cost: '成本',
    leadTime: '提前期',
    days: '天',
  },
} as const

export const partManufacturingCard_i18n_namespace = bundle(
  'parts.manufacturingCard',
  messages,
)

declare global {
  interface I18nResources {
    'parts.manufacturingCard': typeof messages.en
  }
}
