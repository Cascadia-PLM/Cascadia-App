// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    queueUnavailable:
      'Imports run on the background jobs worker, and its job queue cannot be reached right now. Ask an administrator to check that RabbitMQ and the jobs worker are running, then try again.',
    importFailed: 'Import failed',
    importFailedDefault: 'The import failed.',
    importCancelled: 'The import was cancelled.',
    hadReached: 'It had reached: {{message}}.',
    createdBeforeStoppedKept: 'Anything created before it stopped was kept.',
    importingHeading: 'Importing {{itemType}}...',
    creatingItems: 'Creating {{count}} {{itemType}} in the system',
    creatingItemsWithBom:
      'Creating {{count}} {{itemType}} in the system and {{bom}} BOM relationships',
    queuedWaiting: 'Queued, waiting to start…',
    sendingSheet: 'Sending the sheet…',
    workerWaitHint:
      'Still waiting for a jobs worker to start this import. If it does not start soon, ask an administrator to check that the jobs worker is running.',
    importRunsServer:
      'The import runs on the server and keeps going if you close this window.',
    completeHeading: 'Import complete!',
    completedIssuesHeading: 'Import completed with some issues',
    successCreated: 'Successfully created {{count}} {{itemType}}',
    successCreatedWithBom:
      'Successfully created {{count}} {{itemType}} and {{relationships}} BOM relationships',
    createdSummary: 'Created {{success}} of {{total}} {{itemType}}',
    createdSummaryWithBom:
      'Created {{success}} of {{total}} {{itemType}}, {{relationships}} of {{totalRelationships}} relationships',
    itemsCreated: '{{count}} {{itemType}} created',
    rowsFailed_one: '{{count}} row failed',
    rowsFailed_other: '{{count}} rows failed',
    rowFailed: 'Row {{row}}: {{errors}}',
    andMore: '...and {{count}} more',
    relationshipsCreated_one: '{{count}} BOM relationship created',
    relationshipsCreated_other: '{{count}} BOM relationships created',
    relationshipsFailed_one: '{{count}} BOM relationship failed',
    relationshipsFailed_other: '{{count}} BOM relationships failed',
  },
  'zh-CN': {
    queueUnavailable:
      '导入任务在后台任务 worker 上运行，但目前无法连接到其任务队列。请联系管理员检查 RabbitMQ 和任务 worker 是否正在运行，然后重试。',
    importFailed: '导入失败',
    importFailedDefault: '导入失败。',
    importCancelled: '导入已取消。',
    hadReached: '它已进行到：{{message}}。',
    createdBeforeStoppedKept: '停止前已创建的内容均已保留。',
    importingHeading: '正在导入 {{itemType}}...',
    creatingItems: '正在系统中创建 {{count}} 个{{itemType}}',
    creatingItemsWithBom:
      '正在系统中创建 {{count}} 个{{itemType}} 以及 {{bom}} 条物料清单关系',
    queuedWaiting: '已排队，等待开始…',
    sendingSheet: '正在发送表格…',
    workerWaitHint:
      '仍在等待任务 worker 开始此导入。如果它没有很快开始，请管理员检查任务 worker 是否正在运行。',
    importRunsServer: '导入在服务器上运行；即使你关闭此窗口，它也会继续。',
    completeHeading: '导入完成！',
    completedIssuesHeading: '导入已完成，但存在一些问题',
    successCreated: '已成功创建 {{count}} 个{{itemType}}',
    successCreatedWithBom:
      '已成功创建 {{count}} 个{{itemType}} 和 {{relationships}} 条物料清单关系',
    createdSummary: '已创建 {{total}} 个{{itemType}}中的 {{success}} 个',
    createdSummaryWithBom:
      '已创建 {{total}} 个{{itemType}}中的 {{success}} 个，{{totalRelationships}} 条关系中的 {{relationships}} 条',
    itemsCreated: '已创建 {{count}} 个{{itemType}}',
    rowsFailed_one: '{{count}} 行失败',
    rowsFailed_other: '{{count}} 行失败',
    rowFailed: '第 {{row}} 行：{{errors}}',
    andMore: '...以及另外 {{count}} 个',
    relationshipsCreated_one: '已创建 {{count}} 条物料清单关系',
    relationshipsCreated_other: '已创建 {{count}} 条物料清单关系',
    relationshipsFailed_one: '{{count}} 条物料清单关系失败',
    relationshipsFailed_other: '{{count}} 条物料清单关系失败',
  },
} as const

export const importProgressStep_i18n_namespace = bundle(
  'import.importProgressStep',
  messages,
)

declare global {
  interface I18nResources {
    'import.importProgressStep': typeof messages.en
  }
}
