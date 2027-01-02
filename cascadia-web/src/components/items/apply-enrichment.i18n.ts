// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    sourceLink: 'the link',
    sourceImage: 'the image',
    sourceImages: 'the images',
    linkSavedTitle: 'Link saved',
    aiDisconnectedTitle: 'AI isn’t connected',
    aiDisconnectedDescription:
      'AI isn’t connected, so nothing was read from {{source}}.{{linkSaved}} Connect AI in settings to auto-fill from links and images.',
    linkSavedSuffix: ' The link was saved as a custom attribute.',
    couldNotReadTitle: 'Couldn’t read {{source}}',
    couldNotReadDescription:
      'The AI model returned an error.{{textOnly}}{{linkSaved}}',
    textOnlyModel:
      ' A text-only model cannot read images — check the model in AI settings.',
    nothingFoundTitle: 'Nothing found in {{source}}',
    nothingFoundDescription:
      'Couldn’t pull any details from {{source}}.{{warning}}{{linkSaved}}',
    detailsAddedTitle: 'Details added',
    detailsAddedDescription:
      'Filled {{filled}} from {{source}}.{{truncated}}{{warning}}',
    fieldCount_one: '{{count}} field',
    fieldCount_other: '{{count}} fields',
    attributeCount_one: '{{count}} attribute',
    attributeCount_other: '{{count}} attributes',
    capabilityCount_one: '{{count}} capability',
    capabilityCount_other: '{{count}} capabilities',
    truncatedAttributes:
      ' Some attributes were left out — there were more than fit.',
    warningText: ' {{warning}}.',
  },
  'zh-CN': {
    sourceLink: '链接',
    sourceImage: '图片',
    sourceImages: '图片',
    linkSavedTitle: '已保存链接',
    aiDisconnectedTitle: 'AI 未连接',
    aiDisconnectedDescription:
      'AI 未连接，因此未能从{{source}}读取任何内容。{{linkSaved}}请在设置中连接 AI，以从链接和图片自动填充。',
    linkSavedSuffix: '链接已保存为自定义属性。',
    couldNotReadTitle: '无法读取{{source}}',
    couldNotReadDescription: 'AI 模型返回了错误。{{textOnly}}{{linkSaved}}',
    textOnlyModel: '纯文本模型无法读取图片 — 请在 AI 设置中检查模型。',
    nothingFoundTitle: '未在{{source}}中找到任何内容',
    nothingFoundDescription:
      '无法从{{source}}提取任何详细信息。{{warning}}{{linkSaved}}',
    detailsAddedTitle: '已添加详细信息',
    detailsAddedDescription:
      '已从{{source}}填充 {{filled}}。{{truncated}}{{warning}}',
    fieldCount_one: '{{count}} 个字段',
    fieldCount_other: '{{count}} 个字段',
    attributeCount_one: '{{count}} 个属性',
    attributeCount_other: '{{count}} 个属性',
    capabilityCount_one: '{{count}} 项能力',
    capabilityCount_other: '{{count}} 项能力',
    truncatedAttributes: '部分属性未列出 — 数量超出可容纳范围。',
    warningText: ' {{warning}}。',
  },
} as const

export const applyEnrichment_i18n_namespace = bundle(
  'items.applyEnrichment',
  messages,
)

declare global {
  interface I18nResources {
    'items.applyEnrichment': typeof messages.en
  }
}
