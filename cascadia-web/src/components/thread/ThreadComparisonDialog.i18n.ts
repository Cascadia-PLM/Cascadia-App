// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'Compare Thread Versions',
    description:
      'Compare the digital thread for {{item}}{{name}} at different version contexts.',
    domainRequirements: 'Requirements',
    domainEngineering: 'Engineering',
    domainManufacturing: 'Manufacturing',
    domainValidation: 'Validation',
    comparisonFailed: 'Comparison failed',
    loadingContexts: 'Loading version contexts...',
    beforeBaseline: 'Before (baseline)',
    afterCompareTo: 'After (compare to)',
    includeDomains: 'Include Domains',
    selectAtLeastOneDomain: 'Select at least one domain',
    showOnlyChanged: 'Show only changed items (hide unchanged)',
    failedLoadContexts: 'Failed to load version contexts.',
    comparing: 'Comparing threads...',
    analyzing: 'Analyzing changes between version contexts',
    beforeColon: 'Before:',
    afterColon: 'After:',
    reconfigure: 'Reconfigure',
  },
  'zh-CN': {
    title: '比较数字主线版本',
    description: '比较 {{item}}{{name}} 在不同版本上下文中的数字主线。',
    domainRequirements: '需求',
    domainEngineering: '工程',
    domainManufacturing: '制造',
    domainValidation: '验证',
    comparisonFailed: '比较失败',
    loadingContexts: '正在加载版本上下文...',
    beforeBaseline: '之前（基线）',
    afterCompareTo: '之后（比较对象）',
    includeDomains: '包含领域',
    selectAtLeastOneDomain: '请至少选择一个领域',
    showOnlyChanged: '仅显示已更改的对象（隐藏未更改项）',
    failedLoadContexts: '加载版本上下文失败。',
    comparing: '正在比较数字主线...',
    analyzing: '正在分析版本上下文之间的变更',
    beforeColon: '之前：',
    afterColon: '之后：',
    reconfigure: '重新配置',
  },
} as const

export const threadComparisonDialog_i18n_namespace = bundle(
  'thread.threadComparisonDialog',
  messages,
)

declare global {
  interface I18nResources {
    'thread.threadComparisonDialog': typeof messages.en
  }
}
