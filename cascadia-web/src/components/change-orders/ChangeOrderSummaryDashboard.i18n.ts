// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    summaryTitle: 'Change Order Summary',
    unableToLoad: 'Unable to load change order summary',
    noSummary: 'No summary available',
    designsAffected: 'Designs Affected',
    totalItems: 'Total Items',
    validationIssues: 'Validation Issues',
    affectedDesigns: 'Affected Designs',
    affectedDesignsDescription:
      'Designs and branches associated with this change order',
    itemCount_one: '{{count}} item',
    itemCount_other: '{{count}} items',
    checkedOut: 'checked out',
    noDesignsYet: 'No designs affected yet',
    checkoutHint: 'Checkout items to this ECO to see them here',
    addDesign: 'Add Design',
  },
  'zh-CN': {
    summaryTitle: '工程变更单摘要',
    unableToLoad: '无法加载工程变更单摘要',
    noSummary: '暂无摘要',
    designsAffected: '受影响的设计空间',
    totalItems: '对象总数',
    validationIssues: '验证问题',
    affectedDesigns: '受影响的设计空间',
    affectedDesignsDescription: '与此工程变更单关联的设计空间和分支',
    itemCount_one: '{{count}} 个对象',
    itemCount_other: '{{count}} 个对象',
    checkedOut: '已检出',
    noDesignsYet: '尚无受影响的设计空间',
    checkoutHint: '将对象检出到此工程变更单后可在此查看',
    addDesign: '添加设计空间',
  },
} as const

export const changeOrderSummaryDashboard_i18n_namespace = bundle(
  'changeOrders.changeOrderSummaryDashboard',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.changeOrderSummaryDashboard': typeof messages.en
  }
}
