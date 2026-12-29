// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    stillReadingTitle: 'Still reading the last one',
    stillReadingDescription: 'Wait for it to finish, then drop again.',
    readingFirstTitle: 'Reading the first {{count}} images',
    readingFirstDescription: 'Up to {{count}} images can be read at a time.',
    onlyImagesTitle: 'Only images can be read',
    onlyImagesDescription:
      'Drop a photo, screenshot, or spec-sheet image to auto-fill the form.',
    invalidLinkTitle: 'Not a valid link',
    invalidLinkDescription:
      'Drop a web link (http or https) or an image to auto-fill the form.',
    couldNotReadFileTitle: 'Couldn’t read {{name}}',
    couldNotReadFileDescription: 'Try a PNG or JPEG.',
    couldNotReadImage: 'Could not read the image',
    couldNotReadLink: 'Could not read the link',
  },
  'zh-CN': {
    stillReadingTitle: '仍在读取上一次内容',
    stillReadingDescription: '请等待读取完成后再拖入。',
    readingFirstTitle: '正在读取前 {{count}} 张图片',
    readingFirstDescription: '一次最多可读取 {{count}} 张图片。',
    onlyImagesTitle: '只能读取图片',
    onlyImagesDescription: '拖入照片、截图或规格表图片以自动填充表单。',
    invalidLinkTitle: '不是有效链接',
    invalidLinkDescription:
      '拖入网页链接（http 或 https）或图片以自动填充表单。',
    couldNotReadFileTitle: '无法读取 {{name}}',
    couldNotReadFileDescription: '请尝试 PNG 或 JPEG 格式。',
    couldNotReadImage: '无法读取图片',
    couldNotReadLink: '无法读取链接',
  },
} as const

export const useDropEnrichment_i18n_namespace = bundle(
  'items.useDropEnrichment',
  messages,
)

declare global {
  interface I18nResources {
    'items.useDropEnrichment': typeof messages.en
  }
}
