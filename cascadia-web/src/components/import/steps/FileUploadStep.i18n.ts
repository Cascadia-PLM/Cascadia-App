// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    uploadHeading: 'Upload your {{itemType}} file',
    uploadSubheading:
      'Excel (.xlsx) or CSV files are supported, with any number of rows.',
    downloadTemplate: 'Download Template',
    processingFile: 'Processing file...',
    dropHint: 'Drop your file here or click to browse',
    supported: 'Supported: {{extensions}} | Max size: {{size}}',
    previewFirstRows: 'Preview (first 3 rows):',
    moreColumns: '+{{count}} more',
    errorProcessing: 'Error processing file',
    parseFailed:
      'Failed to parse file. Please ensure it is a valid Excel or CSV file.',
    downloadTemplateFailed: 'Failed to download template',
  },
  'zh-CN': {
    uploadHeading: '上传你的 {{itemType}} 文件',
    uploadSubheading: '支持 Excel（.xlsx）或 CSV 文件，行数不限。',
    downloadTemplate: '下载模板',
    processingFile: '正在处理文件...',
    dropHint: '将文件拖到此处，或点击浏览',
    supported: '支持：{{extensions}} | 最大大小：{{size}}',
    previewFirstRows: '预览（前 3 行）：',
    moreColumns: '+{{count}} 个',
    errorProcessing: '处理文件时出错',
    parseFailed: '解析文件失败。请确保它是有效的 Excel 或 CSV 文件。',
    downloadTemplateFailed: '下载模板失败',
  },
} as const

export const fileUploadStep_i18n_namespace = bundle(
  'import.fileUploadStep',
  messages,
)

declare global {
  interface I18nResources {
    'import.fileUploadStep': typeof messages.en
  }
}
