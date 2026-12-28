// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    fromEnvWithName: 'From environment variable {{name}}',
    fromEnv: 'From environment variable',
    databaseOverride: 'Database override',
    defaultValue: 'Default value',
    adminTitle: 'Administration',
    adminSubtitle: 'System configuration and settings',
    vaultConfigTitle: 'Vault Configuration',
    vaultConfigDescription: 'File storage configuration for the vault',
    loadingConfig: 'Loading configuration...',
    storageType: 'Storage Type',
    s3Storage: 'S3 Object Storage',
    azureStorage: 'Azure Blob Storage',
    localFilesystem: 'Local File System',
    localStorage: 'Local Storage',
    vaultLocation: 'Vault Location',
    browse: 'Browse',
    vaultLocationHelp:
      'Specify the directory path where vault files will be stored. This location should be accessible by the application and have adequate storage space.',
    saveConfiguration: 'Save Configuration',
    settingsSaved: 'Settings saved!',
    failedToSave: 'Failed to save',
    failedLoadVaultConfig: 'Failed to load vault configuration.',
    itemTypeConfigTitle: 'Item Type Configuration',
    itemTypeConfigDescription:
      'Configure permissions, states, and labels for item types',
    itemTypeConfigBody:
      'Manage runtime configurations for Part, Document, Change Order, and other item types. Override code defaults without redeploying the application.',
    configureItemTypes: 'Configure Item Types',
    userManagementTitle: 'User Management',
    userManagementDescription:
      'Manage users, reset passwords, and view account status',
    userManagementBody:
      'View all users, reset locked accounts, and manage passwords. Requires the users:manage permission.',
    manageUsers: 'Manage Users',
    apiKeysTitle: 'API Keys',
    apiKeysDescription: 'Issue, scope, and revoke keys for headless clients',
    apiKeysBody:
      'Review every key on the instance, revoke compromised ones, and set the expiration policy applied at issuance. Keys can be scoped to a subset of permissions and roles.',
    manageApiKeys: 'Manage API Keys',
    componentCatalogTitle: 'Component Catalog',
    componentCatalogDescription:
      'Reference library of real, purchasable components and raw stock materials',
    componentCatalogBody:
      'Manage the component catalog used by the design engine during BOM drafting. Browse, add, and import components with specs, pricing, and sourcing info.',
    manageCatalog: 'Manage Catalog',
    setupWizardTitle: 'First-time setup wizard',
    setupWizardDescription:
      'Re-run the guided setup flow to bootstrap users, AI keys, programs, designs and parts',
    setupWizardBody:
      'The wizard auto-launches the first time an administrator signs in after a fresh database. You can re-enter it anytime from here.',
    runSetupWizard: 'Run setup wizard',
    systemTitle: 'System',
    systemDescription: 'About this Cascadia instance',
    versionReported: 'Also reported by',
  },
  'zh-CN': {
    fromEnvWithName: '来自环境变量 {{name}}',
    fromEnv: '来自环境变量',
    databaseOverride: '数据库覆盖值',
    defaultValue: '默认值',
    adminTitle: '管理',
    adminSubtitle: '系统配置与设置',
    vaultConfigTitle: '库配置',
    vaultConfigDescription: '文件库的存储配置',
    loadingConfig: '正在加载配置...',
    storageType: '存储类型',
    s3Storage: 'S3 对象存储',
    azureStorage: 'Azure Blob 存储',
    localFilesystem: '本地文件系统',
    localStorage: '本地存储',
    vaultLocation: '库位置',
    browse: '浏览',
    vaultLocationHelp:
      '指定存储库文件的目录路径。该位置应可由应用访问，并有足够的存储空间。',
    saveConfiguration: '保存配置',
    settingsSaved: '设置已保存！',
    failedToSave: '保存失败',
    failedLoadVaultConfig: '加载库配置失败。',
    itemTypeConfigTitle: '对象类型配置',
    itemTypeConfigDescription: '配置对象类型的权限、状态和标签',
    itemTypeConfigBody:
      '管理零件、文档、工程变更单及其他对象类型的运行时配置，无需重新部署应用即可覆盖代码默认值。',
    configureItemTypes: '配置对象类型',
    userManagementTitle: '用户管理',
    userManagementDescription: '管理用户、重置密码并查看账户状态',
    userManagementBody:
      '查看所有用户、解锁被锁定的账户并管理密码。需要 users:manage 权限。',
    manageUsers: '管理用户',
    apiKeysTitle: 'API 密钥',
    apiKeysDescription: '为无头客户端签发、限定范围和撤销密钥',
    apiKeysBody:
      '查看实例上的所有密钥，撤销已泄露的密钥，并设置签发时应用的过期策略。密钥可限定为权限和角色的子集。',
    manageApiKeys: '管理 API 密钥',
    componentCatalogTitle: '组件目录',
    componentCatalogDescription: '真实可采购组件和原材料库存的参考库',
    componentCatalogBody:
      '管理设计引擎在物料清单起草期间使用的组件目录。可浏览、添加和导入包含规格、价格与采购信息的组件。',
    manageCatalog: '管理目录',
    setupWizardTitle: '首次设置向导',
    setupWizardDescription:
      '重新运行引导式设置流程，以初始化用户、AI 密钥、项目、设计空间和零件',
    setupWizardBody:
      '在全新数据库后首次以管理员身份登录时，向导会自动启动。你随时可以从此处重新进入。',
    runSetupWizard: '运行设置向导',
    systemTitle: '系统',
    systemDescription: '关于此 Cascadia 实例',
    versionReported: '也可通过以下接口获取',
  },
} as const

export const adminIndex_i18n_namespace = bundle('routes.admin.index', messages)

declare global {
  interface I18nResources {
    'routes.admin.index': typeof messages.en
  }
}
