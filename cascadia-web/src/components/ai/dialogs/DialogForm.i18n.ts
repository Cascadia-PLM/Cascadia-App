// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    selectOptionWithId: '{{label}} (id: {{value}})',
    selectOption: '{{label}} ({{value}})',
    line: '- {{label}}: {{value}}',
    submittedForm: 'Submitted form "{{title}}":',
    leftBlank: 'Left blank: {{labels}}',
    fieldRequired: '{{label}} is required',
  },
  'zh-CN': {
    selectOptionWithId: '{{label}}（id：{{value}}）',
    selectOption: '{{label}}（{{value}}）',
    line: '- {{label}}：{{value}}',
    submittedForm: '提交的表单“{{title}}”：',
    leftBlank: '留空：{{labels}}',
    fieldRequired: '{{label}} 为必填项',
  },
} as const

export const dialogForm_i18n_namespace = bundle(
  'components.ai.dialogForm',
  messages,
)

declare global {
  interface I18nResources {
    'components.ai.dialogForm': typeof messages.en
  }
}
