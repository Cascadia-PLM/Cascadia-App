// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    saveFailed: 'Failed to save variant data',
    saving: 'Saving…',
    saveVariantData: 'Save variant data',
    productFamily: 'Product family',
    productFamilyDescription:
      'Groups independently revisioned Part variants. For example, family P3001 contains variants V1, V2 and V3; this Part keeps its own item number, files and lifecycle.',
    familyCode: 'Family code',
    variantCode: 'Variant code',
    configure: 'Configure',
    configureDescription:
      'Pick a value per family to see the BOM a configuration resolves to, then save the selections as a make.',
    optionModel: 'Option model',
    optionModelDescription:
      'The families a configuration selects from, and the constraints between them. BOM lines reference these.',
    executionsTitle: 'Executions (MK)',
    executionsDescription:
      'Named configurations of this exact Part revision. Executions do not revise independently; the full designation is composed as item number + revision + MK code.',
    checks: 'Checks',
    checksDescription: 'Whether the model, the makes and the BOM lines agree.',
    errorCount_one: '{{count}} error',
    errorCount_other: '{{count}} errors',
    warningCount_one: '{{count}} warning',
    warningCount_other: '{{count}} warnings',
    clean: 'clean',
    checking: 'Checking…',
    nothingToReport: 'Nothing to report.',
  },
  'zh-CN': {
    saveFailed: '保存变体数据失败',
    saving: '保存中...',
    saveVariantData: '保存变体数据',
    productFamily: '产品族',
    productFamilyDescription:
      '将独立修订的零件变体分组。例如，族 P3001 包含变体 V1、V2 和 V3；此零件保留自己的对象编号、文件和生命周期。',
    familyCode: '族编码',
    variantCode: '变体编码',
    configure: '配置',
    configureDescription:
      '为每个选项类别选择一个值以查看该配置解析出的物料清单，然后将所选内容保存为配置组合。',
    optionModel: '选项模型',
    optionModelDescription:
      '配置可选的选项类别，以及选项类别之间的约束。物料清单行会引用这些内容。',
    executionsTitle: '配置组合（MK）',
    executionsDescription:
      '此确切零件修订的命名配置。配置组合不独立修订；完整代号由对象编号 + 修订 + MK 编码组成。',
    checks: '检查',
    checksDescription: '模型、配置组合与物料清单行是否一致。',
    errorCount_one: '{{count}} 个错误',
    errorCount_other: '{{count}} 个错误',
    warningCount_one: '{{count}} 个警告',
    warningCount_other: '{{count}} 个警告',
    clean: '无问题',
    checking: '检查中...',
    nothingToReport: '没有需要报告的问题。',
  },
} as const

export const partVariantsTab_i18n_namespace = bundle(
  'variants.partVariantsTab',
  messages,
)

declare global {
  interface I18nResources {
    'variants.partVariantsTab': typeof messages.en
  }
}
