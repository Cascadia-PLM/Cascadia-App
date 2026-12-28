// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    selectDesignStep: 'Select Design',
    selectProgramStep: 'Select Program',
    uploadFileStep: 'Upload File',
    mapColumnsStep: 'Map Columns',
    reviewStep: 'Review',
    importStep: 'Import',
    dialogTitle: 'Import {{itemType}}',
    dialogDescription: 'Import {{itemType}} from an Excel (.xlsx) or CSV file',
    done: 'Done',
    processing: 'Processing...',
    continue: 'Continue',
    importCount: 'Import {{count}} {{itemType}}',
  },
  'zh-CN': {
    selectDesignStep: '选择设计空间',
    selectProgramStep: '选择项目',
    uploadFileStep: '上传文件',
    mapColumnsStep: '映射列',
    reviewStep: '检查',
    importStep: '导入',
    dialogTitle: '导入{{itemType}}',
    dialogDescription: '从 Excel (.xlsx) 或 CSV 文件导入{{itemType}}',
    done: '完成',
    processing: '处理中...',
    continue: '继续',
    importCount: '导入 {{count}} 个{{itemType}}',
  },
} as const

export const importDialog_i18n_namespace = bundle(
  'import.importDialog',
  messages,
)

declare global {
  interface I18nResources {
    'import.importDialog': typeof messages.en
  }
}
