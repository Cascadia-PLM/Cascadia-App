// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    azureTitle: 'Azure Blob Storage Configuration',
    s3Title: 'S3 Configuration',
    container: 'Container',
    storageAccount: 'Storage Account',
    keyPrefix: 'Key Prefix',
    customEndpoint: 'Custom Endpoint',
    bucket: 'Bucket',
    region: 'Region',
    configuredConnectionString: 'Configured (connection string)',
    ambientCredentialsAzure: 'Using managed identity / Entra ID',
    configuredExplicitKeys: 'Configured (explicit keys)',
    ambientCredentialsS3: 'Using IAM role / instance profile',
    fromEnvironmentVariable: 'From environment variable {{envVar}}',
    defaultValue: 'Default value',
    credentials: 'Credentials',
  },
  'zh-CN': {
    azureTitle: 'Azure Blob 存储配置',
    s3Title: 'S3 配置',
    container: '容器',
    storageAccount: '存储账户',
    keyPrefix: '键前缀',
    customEndpoint: '自定义端点',
    bucket: '存储桶',
    region: '区域',
    configuredConnectionString: '已配置（连接字符串）',
    ambientCredentialsAzure: '使用托管标识 / Entra ID',
    configuredExplicitKeys: '已配置（显式密钥）',
    ambientCredentialsS3: '使用 IAM 角色 / 实例配置文件',
    fromEnvironmentVariable: '来自环境变量 {{envVar}}',
    defaultValue: '默认值',
    credentials: '凭据',
  },
} as const

export const objectStoreConfig_i18n_namespace = bundle(
  'vault.objectStoreConfig',
  messages,
)

declare global {
  interface I18nResources {
    'vault.objectStoreConfig': typeof messages.en
  }
}
