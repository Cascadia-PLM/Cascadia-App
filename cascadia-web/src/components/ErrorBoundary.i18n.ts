// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    somethingWentWrong: 'Something went wrong',
    unexpectedError:
      'An unexpected error occurred. Please try again or contact support if the problem persists.',
    errorDetails: 'Error details:',
    reloadPage: 'Reload Page',
    home: 'Home',
    failedToLoad: 'Failed to load',
  },
  'zh-CN': {
    somethingWentWrong: '出错了',
    unexpectedError: '出现意外错误，请重试。如果问题仍然存在，请联系支持人员。',
    errorDetails: '错误详情：',
    reloadPage: '重新加载页面',
    home: '首页',
    failedToLoad: '加载失败',
  },
} as const

export const errorBoundary_i18n_namespace = bundle(
  'components.errorBoundary',
  messages,
)

declare global {
  interface I18nResources {
    'components.errorBoundary': typeof messages.en
  }
}
