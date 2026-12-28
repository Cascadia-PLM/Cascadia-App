// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loading: 'Loading images...',
    noImages: 'No images attached to this item',
    uploadHint: 'Upload an image on the Details tab to start a gallery',
    uploaded: 'uploaded {{date}}',
    position: '{{current}} of {{total}}',
    previousImage: 'Previous image',
    nextImage: 'Next image',
  },
  'zh-CN': {
    loading: '正在加载图片...',
    noImages: '此对象未附加图片',
    uploadHint: '在“详情”页签上传图片以开始图库',
    uploaded: '上传于 {{date}}',
    position: '第 {{current}} 张，共 {{total}} 张',
    previousImage: '上一张图片',
    nextImage: '下一张图片',
  },
} as const

export const imageGallery_i18n_namespace = bundle(
  'vault.imageGallery',
  messages,
)

declare global {
  interface I18nResources {
    'vault.imageGallery': typeof messages.en
  }
}
