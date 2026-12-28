// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    addFailed: 'Could not add markup',
    updateFailed: 'Could not update markup',
    deleteFailed: 'Could not delete markup',
    addComment: 'Add a comment',
    commentDescription: 'Pinned to the point you clicked.',
    addTextLabel: 'Add a text label',
    textLabelDescription: 'Drawn onto the page at the point you clicked.',
    editMarkup: 'Edit markup',
    editDescription: 'Clear the text and save to leave it blank.',
  },
  'zh-CN': {
    addFailed: '无法添加标注',
    updateFailed: '无法更新标注',
    deleteFailed: '无法删除标注',
    addComment: '添加评论',
    commentDescription: '固定在点击的位置。',
    addTextLabel: '添加文本标签',
    textLabelDescription: '绘制在页面中点击的位置。',
    editMarkup: '编辑标注',
    editDescription: '清空文本并保存可留空。',
  },
} as const

export const useFileMarkup_i18n_namespace = bundle('vault.fileMarkup', messages)

declare global {
  interface I18nResources {
    'vault.fileMarkup': typeof messages.en
  }
}
