// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    uploadFailed: 'Upload failed',
    dropHere: 'Drop files here or click to browse',
    maxFileSize: 'Maximum file size: {{size}}',
    selectFiles: 'Select Files',
    selectedFiles: 'Selected Files ({{count}})',
    willBeThumbnail: 'Will be used as thumbnail',
    doNotUseAsThumbnail: 'Do not use as thumbnail',
    useAsThumbnail: 'Use as thumbnail',
    uploadFiles_one: 'Upload {{count}} File',
    uploadFiles_other: 'Upload {{count}} Files',
  },
  'zh-CN': {
    uploadFailed: '上传失败',
    dropHere: '将文件拖到此处或点击浏览',
    maxFileSize: '最大文件大小：{{size}}',
    selectFiles: '选择文件',
    selectedFiles: '已选文件 ({{count}})',
    willBeThumbnail: '将用作缩略图',
    doNotUseAsThumbnail: '不用作缩略图',
    useAsThumbnail: '用作缩略图',
    uploadFiles_one: '上传 {{count}} 个文件',
    uploadFiles_other: '上传 {{count}} 个文件',
  },
} as const

export const fileUploadZone_i18n_namespace = bundle(
  'vault.fileUploadZone',
  messages,
)

declare global {
  interface I18nResources {
    'vault.fileUploadZone': typeof messages.en
  }
}
