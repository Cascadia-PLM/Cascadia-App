// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'Create New Program',
    subtitle: 'Enter the details for the new program',
    programDetails: 'Program Details',
    requiredFieldsNote: 'All fields marked with * are required.',
    programCreated: 'Program created',
    programCreatedDescription: '{{code}} has been created successfully',
    failedToCreateProgram: 'Failed to create program',
  },
  'zh-CN': {
    title: '创建新项目',
    subtitle: '输入新项目的信息',
    programDetails: '项目详情',
    requiredFieldsNote: '所有带 * 的字段均为必填项。',
    programCreated: '项目已创建',
    programCreatedDescription: '{{code}} 已成功创建',
    failedToCreateProgram: '创建项目失败',
  },
} as const

export const programNew_i18n_namespace = bundle('routes.programNew', messages)

declare global {
  interface I18nResources {
    'routes.programNew': typeof messages.en
  }
}
