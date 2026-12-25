// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    group: 'Requirements',
    requirements: 'Requirements',
    testPlans: 'Test Plans',
    testCases: 'Test Cases',
  },
  'zh-CN': {
    group: '需求',
    requirements: '需求',
    testPlans: '测试计划',
    testCases: '测试用例',
  },
} as const

export const requirementsNav_i18n_namespace = bundle(
  'modules.requirements.nav',
  messages,
)

declare global {
  interface I18nResources {
    'modules.requirements.nav': typeof messages.en
  }
}
