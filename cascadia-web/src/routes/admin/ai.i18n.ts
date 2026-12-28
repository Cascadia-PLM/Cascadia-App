// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'AI Assistant',
    subtitle: 'Configure the AI chatbot provider and settings',
    loadingSettings: 'Loading AI settings...',
    envVarsDetected: 'Environment variables detected',
    configured: 'configured',
    envVarsOverride:
      'Database settings will override environment variables when enabled.',
    assistantStatus: 'AI Assistant Status',
    enabled: 'Enabled',
    assistantAria: 'AI assistant',
    assistantToggleDescription:
      'Enable or disable the AI chatbot for all users',
    providerConfig: 'Provider Configuration',
    providerConfigDescription:
      'Select your AI provider and configure API credentials',
    selectProvider: 'Select a provider',
    apiKey: 'API Key',
    apiKeyPlaceholder: 'Enter your {{provider}} API key',
    hideApiKey: 'Hide API key',
    showApiKey: 'Show API key',
    useEnvVarHint: 'Leave blank to use environment variable',
    model: 'Model',
    selectModel: 'Select a model',
    refreshModels: 'Refresh model list from provider',
    loadingModels: 'Loading models…',
    modelsAvailable: '{{count}} models available from {{source}}.',
    builtInModels: 'Showing the built-in list. {{reason}}',
    baseUrl: 'Base URL',
    optionalHint: '(optional)',
    ollamaHelp: 'URL of your local Ollama instance',
    deepseekHelp:
      'Default is https://api.deepseek.com/v1 — change only for a proxy',
    openaiCompatibleHelp:
      'Custom endpoint for OpenAI-compatible APIs (e.g., Azure OpenAI)',
    testing: 'Testing...',
    testConnection: 'Test Connection',
    saveConfiguration: 'Save Configuration',
    settingsSaved: 'Settings saved successfully!',
  },
  'zh-CN': {
    title: 'AI 助手',
    subtitle: '配置 AI 聊天机器人提供商和设置',
    loadingSettings: '正在加载 AI 设置...',
    envVarsDetected: '检测到环境变量',
    configured: '已配置',
    envVarsOverride: '启用后，数据库设置会覆盖环境变量。',
    assistantStatus: 'AI 助手状态',
    enabled: '已启用',
    assistantAria: 'AI 助手',
    assistantToggleDescription: '为所有用户启用或禁用 AI 聊天机器人',
    providerConfig: '提供商配置',
    providerConfigDescription: '选择 AI 提供商并配置 API 凭据',
    selectProvider: '选择提供商',
    apiKey: 'API 密钥',
    apiKeyPlaceholder: '输入你的 {{provider}} API 密钥',
    hideApiKey: '隐藏 API 密钥',
    showApiKey: '显示 API 密钥',
    useEnvVarHint: '留空以使用环境变量',
    model: '模型',
    selectModel: '选择模型',
    refreshModels: '从提供商刷新模型列表',
    loadingModels: '正在加载模型…',
    modelsAvailable: '{{source}} 提供 {{count}} 个可用模型。',
    builtInModels: '当前显示内置列表。{{reason}}',
    baseUrl: '基础 URL',
    optionalHint: '（可选）',
    ollamaHelp: '本地 Ollama 实例的 URL',
    deepseekHelp: '默认为 https://api.deepseek.com/v1 — 仅在需要代理时更改',
    openaiCompatibleHelp: 'OpenAI 兼容 API 的自定义端点（例如 Azure OpenAI）',
    testing: '测试中...',
    testConnection: '测试连接',
    saveConfiguration: '保存配置',
    settingsSaved: '设置已成功保存！',
  },
} as const

export const adminAi_i18n_namespace = bundle('routes.admin.ai', messages)

declare global {
  interface I18nResources {
    'routes.admin.ai': typeof messages.en
  }
}
