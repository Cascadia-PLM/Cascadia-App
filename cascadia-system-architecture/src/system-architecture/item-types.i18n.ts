// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const names = {
  en: {
    SystemElement: 'System Element',
    SystemElement_plural: 'System Elements',
    Interface: 'Interface',
    Interface_plural: 'Interfaces',
  } as const,
  'zh-CN': {
    SystemElement: '系统元素',
    SystemElement_plural: '系统元素',
    Interface: '接口',
    Interface_plural: '接口',
  } as const,
} as const

bundle('modules.systemArchitecture.itemTypes', names)

const descriptions = {
  en: {
    SystemElement: 'A system, subsystem, or module in the architecture tree',
    Interface: 'A connection or interface between system elements',
  } as const,
  'zh-CN': {
    SystemElement: '架构树中的系统、子系统或模块',
    Interface: '系统元素之间的连接或接口',
  } as const,
} as const

bundle('modules.systemArchitecture.itemTypes.description', descriptions)

declare global {
  interface I18nResources {
    'modules.systemArchitecture.itemTypes': typeof names.en
    'modules.systemArchitecture.itemTypes.description': typeof descriptions.en
  }
}
