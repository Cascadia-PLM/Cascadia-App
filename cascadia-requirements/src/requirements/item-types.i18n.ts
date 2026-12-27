// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const en = {
  Requirement: 'Requirement',
  Requirement_plural: 'Requirements',
  TestPlan: 'Test Plan',
  TestPlan_plural: 'Test Plans',
  TestCase: 'Test Case',
  TestCase_plural: 'Test Cases',
} as const

const zh = {
  Requirement: '需求',
  TestPlan: '测试计划',
  TestCase: '测试用例',
} as const

const messages = { en, 'zh-CN': zh } as const

export const requirementsItemTypes_i18n_namespace = bundle(
  'modules.requirements.itemTypes',
  messages,
)

declare global {
  interface I18nResources {
    'modules.requirements.itemTypes': typeof messages.en
  }
}
