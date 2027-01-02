// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    attachedNotice:
      'Attached when you save — the first image becomes the thumbnail.',
  },
  'zh-CN': {
    attachedNotice: '保存时附加 — 第一张图片将成为缩略图。',
  },
} as const

export const pendingImageStrip_i18n_namespace = bundle(
  'items.pendingImageStrip',
  messages,
)

declare global {
  interface I18nResources {
    'items.pendingImageStrip': typeof messages.en
  }
}
