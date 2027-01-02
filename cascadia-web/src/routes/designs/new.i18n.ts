// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    createdTitle: 'Design created',
    createdDescription: '{{code}} has been created successfully',
    createFailed: 'Failed to create design',
    title: 'Create New Design',
    subtitle: 'Enter the details for the new design',
    designDetails: 'Design Details',
    requiredFields: 'All fields marked with * are required.',
  },
  'zh-CN': {
    createdTitle: '设计空间已创建',
    createdDescription: '{{code}} 创建成功',
    createFailed: '创建设计空间失败',
    title: '创建设计空间',
    subtitle: '输入新设计空间的详细信息',
    designDetails: '设计空间详情',
    requiredFields: '所有带 * 的字段均为必填项。',
  },
} as const

export const designNew_i18n_namespace = bundle('routes.designNew', messages)

declare global {
  interface I18nResources {
    'routes.designNew': typeof messages.en
  }
}
