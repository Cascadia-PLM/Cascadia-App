// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const names = {
  en: {
    Requirement: 'Requirement',
    Requirement_plural: 'Requirements',
    TestPlan: 'Test Plan',
    TestPlan_plural: 'Test Plans',
    TestCase: 'Test Case',
    TestCase_plural: 'Test Cases',
  } as const,
  'zh-CN': {
    Requirement: '需求',
    Requirement_plural: '需求',
    TestPlan: '测试计划',
    TestPlan_plural: '测试计划',
    TestCase: '测试用例',
    TestCase_plural: '测试用例',
  } as const,
} as const

bundle('modules.requirements.itemTypes', names)

const descriptions = {
  en: {
    Requirement: 'A verifiable statement of what the product must do',
    TestPlan: 'A structured plan for verifying requirements',
    TestCase: 'A repeatable test that verifies or validates an item',
  } as const,
  'zh-CN': {
    Requirement: '关于产品必须做什么的可验证声明',
    TestPlan: '验证需求的结构化计划',
    TestCase: '验证或确认对象的可重复测试',
  } as const,
} as const

bundle('modules.requirements.itemTypes.description', descriptions)

declare global {
  interface I18nResources {
    'modules.requirements.itemTypes': typeof names.en
    'modules.requirements.itemTypes.description': typeof descriptions.en
  }
}
