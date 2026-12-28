// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    deadTitle:
      'Exhausted its attempts. The event was never delivered, and the log row is the record of that.',
    expiredTitle:
      'Dropped rather than sent: older than the maximum pending age when the pump reached it, or still queued when the subscription was deleted.',
    delivered: 'delivered',
    pending: 'pending',
    dead: 'dead',
    expired: 'expired',
    title: 'Delivery log — {{name}}',
    description:
      'Newest first. Deliveries go out in event order within a subscription, so a failure holds the line until it succeeds or runs out of attempts.',
    nothingDelivered: 'Nothing delivered yet.',
    seq: 'Seq',
    event: 'Event',
    response: 'Response',
    showingNewest: 'Showing the newest {{count}} deliveries.',
    allOnRecord:
      'That is every delivery still on record. Settled deliveries are pruned once they pass the retention period.',
    loadOlder: 'Load older deliveries',
  },
  'zh-CN': {
    deadTitle: '已耗尽尝试次数。该事件从未被投递，此日志行即为记录。',
    expiredTitle:
      '未发送而直接丢弃：在泵取到时已超过最大待处理时长，或在订阅被删除时仍在队列中。',
    delivered: '已投递',
    pending: '待处理',
    dead: '已失败',
    expired: '已过期',
    title: '投递日志 — {{name}}',
    description:
      '按时间从新到旧。订阅内的投递按事件顺序发出，因此一次失败会阻塞后续投递，直到成功或耗尽尝试次数。',
    nothingDelivered: '尚未投递任何内容。',
    seq: '序号',
    event: '事件',
    response: '响应',
    showingNewest: '显示最新的 {{count}} 条投递。',
    allOnRecord:
      '这是记录中保留的全部投递。已完成的投递在超过保留期后会被清理。',
    loadOlder: '加载更早的投递',
  },
} as const

export const webhookDeliveriesDialog_i18n_namespace = bundle(
  'components.webhooks.deliveriesDialog',
  messages,
)

declare global {
  interface I18nResources {
    'components.webhooks.deliveriesDialog': typeof messages.en
  }
}
