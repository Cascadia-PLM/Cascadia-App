// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    updatedTitle: 'Design updated',
    updatedDescription: '{{code}} has been updated successfully',
    updateFailed: 'Failed to update design',
    title: 'Edit Design',
    subtitle: 'Update details for {{code}}',
    designDetails: 'Design Details',
    requiredFields: 'All fields marked with * are required.',
  },
  'zh-CN': {
    updatedTitle: '设计空间已更新',
    updatedDescription: '{{code}} 更新成功',
    updateFailed: '更新设计空间失败',
    title: '编辑设计空间',
    subtitle: '更新 {{code}} 的详细信息',
    designDetails: '设计空间详情',
    requiredFields: '所有带 * 的字段均为必填项。',
  },
} as const

export const designEdit_i18n_namespace = bundle('routes.designEdit', messages)

declare global {
  interface I18nResources {
    'routes.designEdit': typeof messages.en
  }
}
