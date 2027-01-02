// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    moreCharacters: '… {{count}} more characters',
    failedToRetry: 'Failed to retry job',
    cancelConfirm: 'Are you sure you want to cancel this job?',
    failedToCancel: 'Failed to cancel job',
    filterByType: 'Filter by type...',
    statusQueued: 'Queued',
    statusRunning: 'Running',
    statusCompleted: 'Completed',
    priorityNormal: 'Normal',
    progress: 'Progress',
    completed: 'Completed',
    retryJob: 'Retry Job',
    cancelJob: 'Cancel Job',
    backgroundJobs: 'Background Jobs',
    autoRefreshOn: 'Auto-refresh On',
    autoRefreshOff: 'Auto-refresh Off',
    totalJobs: 'Total Jobs',
    loadingJobs: 'Loading jobs...',
    noJobsFound: 'No jobs found',
    noJobsDescription: 'Background jobs will appear here when submitted',
    jobDetails: 'Job Details',
    payload: 'Payload',
    result: 'Result',
    logs: 'Logs',
    loadingLogs: 'Loading logs...',
    noLogsRecorded: 'No logs recorded',
  },
  'zh-CN': {
    moreCharacters: '... 还有 {{count}} 个字符',
    failedToRetry: '重试作业失败',
    cancelConfirm: '确定要取消此作业吗？',
    failedToCancel: '取消作业失败',
    filterByType: '按类型筛选...',
    statusQueued: '已排队',
    statusRunning: '运行中',
    statusCompleted: '已完成',
    priorityNormal: '普通',
    progress: '进度',
    completed: '完成时间',
    retryJob: '重试作业',
    cancelJob: '取消作业',
    backgroundJobs: '后台作业',
    autoRefreshOn: '自动刷新：开',
    autoRefreshOff: '自动刷新：关',
    totalJobs: '作业总数',
    loadingJobs: '加载作业中...',
    noJobsFound: '未找到作业',
    noJobsDescription: '提交的后台作业会显示在这里',
    jobDetails: '作业详情',
    payload: '载荷',
    result: '结果',
    logs: '日志',
    loadingLogs: '加载日志中...',
    noLogsRecorded: '未记录日志',
  },
} as const

export const adminJobs_i18n_namespace = bundle('routes.admin.jobs', messages)

declare global {
  interface I18nResources {
    'routes.admin.jobs': typeof messages.en
  }
}
