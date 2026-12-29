// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadingDrivers: 'Loading available drivers...',
    noDrivers: 'No Driving lifecycles found. Create an ECO workflow first.',
    allowedDrivers: 'Allowed Drivers',
    allowedDriversHelp:
      'Select which ECO workflows can control items using this lifecycle.',
    noDriversWarning:
      'If none selected, any ECO can control items on this lifecycle.',
  },
  'zh-CN': {
    loadingDrivers: '正在加载可用的驱动工作流...',
    noDrivers: '未找到驱动工作流。请先创建一个 ECO 工作流。',
    allowedDrivers: '允许的驱动工作流',
    allowedDriversHelp: '选择哪些 ECO 工作流可以控制使用此生命周期的对象。',
    noDriversWarning:
      '如果未选择任何项，任何 ECO 都可以控制此生命周期中的对象。',
  },
} as const

export const driverSelector_i18n_namespace = bundle(
  'components.lifecycles.driverSelector',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.driverSelector': typeof messages.en
  }
}
