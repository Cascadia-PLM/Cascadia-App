// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    buildArtifact: 'Build Artifact',
    attachedArtifact: 'Attached artifact',
    noArtifact: 'No build artifact attached.',
    attachedTitle: 'Build artifact attached',
    detachedTitle: 'Build artifact detached',
    detachedDescription: 'The vault file was kept',
    uploadFailedTitle: 'Failed to upload build artifact',
    detachFailedTitle: 'Failed to detach build artifact',
    uploadReturnedNoFile: 'Upload returned no file',
    detach: 'Detach',
    replaceArtifact: 'Replace artifact',
    uploadArtifact: 'Upload artifact',
  },
  'zh-CN': {
    buildArtifact: '构建产物',
    attachedArtifact: '已附加产物',
    noArtifact: '尚未附加构建产物。',
    attachedTitle: '构建产物已附加',
    detachedTitle: '构建产物已解除',
    detachedDescription: '文件库中的文件已保留',
    uploadFailedTitle: '上传构建产物失败',
    detachFailedTitle: '解除构建产物失败',
    uploadReturnedNoFile: '上传未返回文件',
    detach: '解除',
    replaceArtifact: '替换产物',
    uploadArtifact: '上传产物',
  },
} as const

export const buildArtifactCard_i18n_namespace = bundle(
  'software.buildArtifactCard',
  messages,
)

declare global {
  interface I18nResources {
    'software.buildArtifactCard': typeof messages.en
  }
}
