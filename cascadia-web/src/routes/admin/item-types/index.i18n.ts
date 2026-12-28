// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    reloadedSuccessfully: 'Configurations reloaded successfully',
    loadingConfigurations: 'Loading configurations...',
    title: 'Item Type Configuration',
    subtitle: 'Assign the lifecycle that governs each item type',
    typeCount_one: '{{count}} Type',
    typeCount_other: '{{count}} Types',
    reloading: 'Reloading...',
    reloadAll: 'Reload All',
    codeFirstLabel: 'Code-First Configuration:',
    codeFirstDescription:
      'Item types are defined in code with TypeScript type safety — their names, fields, relationships and numbering ship with the release. Which lifecycle governs a type is the runtime setting, and it takes effect immediately.',
    accessByRolePrefix:
      'Access is granted by role rather than per item type; see',
    configure: 'Configure',
    codeDefinition: 'Code Definition',
    runtimeOverride: 'Runtime Override',
    relationshipsCount: 'Relationships ({{count}}):',
    noneDefined: 'None defined',
    noItemTypesFound: 'No Item Types Found',
    noItemTypesDescription:
      'Item types should be registered in code. Check the server logs for registration errors.',
  },
  'zh-CN': {
    reloadedSuccessfully: '配置已成功重新加载',
    loadingConfigurations: '正在加载配置...',
    title: '对象类型配置',
    subtitle: '为每个对象类型指定管辖其生命周期',
    typeCount_one: '{{count}} 个类型',
    typeCount_other: '{{count}} 个类型',
    reloading: '正在重新加载...',
    reloadAll: '全部重新加载',
    codeFirstLabel: '代码优先配置：',
    codeFirstDescription:
      '对象类型通过代码定义，并具有 TypeScript 类型安全——其名称、字段、关系和编号随版本发布。由哪个生命周期管辖某个类型是运行时设置，会立即生效。',
    accessByRolePrefix: '访问权限按角色授予，而不是按对象类型授予；请参阅',
    configure: '配置',
    codeDefinition: '代码定义',
    runtimeOverride: '运行时覆盖',
    relationshipsCount: '关系（{{count}}）：',
    noneDefined: '未定义',
    noItemTypesFound: '未找到对象类型',
    noItemTypesDescription:
      '对象类型应在代码中注册。请检查服务器日志中的注册错误。',
  },
} as const

export const adminItemTypes_i18n_namespace = bundle(
  'routes.admin.itemTypes',
  messages,
)

declare global {
  interface I18nResources {
    'routes.admin.itemTypes': typeof messages.en
  }
}
