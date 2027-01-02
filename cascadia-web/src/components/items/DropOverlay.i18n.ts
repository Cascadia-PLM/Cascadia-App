// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    readingImage: 'Reading the image and filling in details…',
    readingLink: 'Reading the link and filling in details…',
    dropTitle: 'Drop a link or image to auto-fill this form',
    dropDescription:
      'A product page, photo, nameplate, or spec sheet — we’ll fill the empty fields from it',
  },
  'zh-CN': {
    readingImage: '读取图片并填写详细信息中...',
    readingLink: '读取链接并填写详细信息中...',
    dropTitle: '拖入链接或图片以自动填充此表单',
    dropDescription: '产品页面、照片、铭牌或规格表——我们会从中填充空白字段',
  },
} as const

export const dropOverlay_i18n_namespace = bundle('items.dropOverlay', messages)

declare global {
  interface I18nResources {
    'items.dropOverlay': typeof messages.en
  }
}
