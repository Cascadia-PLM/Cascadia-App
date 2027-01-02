// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    lifecycleType: 'Lifecycle Type',
    freeLabel: 'Free',
    freeDescription: 'Self-controlled with manual transitions',
    freeExamples: 'Programs, Projects, Designs',
    drivenLabel: 'Driven',
    drivenDescription:
      'Controlled by change orders (states only, no transitions)',
    drivenExamples: 'Parts, Documents',
    drivingLabel: 'Driving',
    drivingDescription: 'Change-order workflows that drive Driven lifecycles',
    drivingExamples: 'Change Orders (ECO, XCO, MCO)',
    drivenNotice:
      'Driven lifecycles only define valid states. Transitions are handled automatically when ECOs move affected items between states.',
    drivingNotice:
      'Driving lifecycles can include "Transition Driven Item" actions on their transitions to move affected items to target states.',
  },
  'zh-CN': {
    lifecycleType: '生命周期类型',
    freeLabel: '自由',
    freeDescription: '自主控制，使用手动转换',
    freeExamples: '项目、工程、设计空间',
    drivenLabel: '受驱动',
    drivenDescription: '由工程变更单控制（仅定义状态，无转换）',
    drivenExamples: '零件、文档',
    drivingLabel: '驱动工作流',
    drivingDescription: '用于驱动“受驱动”生命周期的工程变更单工作流',
    drivingExamples: '工程变更单（ECO、XCO、MCO）',
    drivenNotice:
      '受驱动生命周期仅定义有效状态。当 ECO 在状态之间移动受影响对象时，转换会自动处理。',
    drivingNotice:
      '驱动工作流可以在其转换中包含“转换受驱动对象”操作，以将受影响对象移动到目标状态。',
  },
} as const

export const lifecycleTypeSelector_i18n_namespace = bundle(
  'components.lifecycles.lifecycleTypeSelector',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.lifecycleTypeSelector': typeof messages.en
  }
}
