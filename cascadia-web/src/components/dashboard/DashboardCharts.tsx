// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

'use client'

import { useTranslation } from 'react-i18next'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { dashboard_i18n_namespace } from './dashboard.i18n'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'

interface WeeklyDataPoint {
  date: string
  count: number
}

// A type alias, not an interface: Recharts' `ChartDataInput` requires a string
// index signature, and TypeScript only infers an implicit one for type aliases.
type CategoryDataPoint = {
  name: string
  value: number
}

interface DashboardChartsProps {
  changeOrdersWeekly: Array<WeeklyDataPoint>
  partsReleasedWeekly: Array<WeeklyDataPoint>
  partsByType: Array<CategoryDataPoint>
  tasksByPriority: Array<CategoryDataPoint>
}

// Series colours come from the theme tokens in src/styles.css, so the charts
// follow the accent and the light/dark switch like the rest of the page. SVG
// fills accept var() directly.
const PART_TYPE_COLORS = [
  'var(--accent)',
  'var(--graphite-400)',
  'var(--blueprint-300)',
  'var(--graphite-300)',
  'var(--blueprint-800)',
]
const PRIORITY_COLORS: Record<string, string> = {
  high: 'var(--danger)',
  medium: 'var(--warning)',
  low: 'var(--graphite-400)',
  Unspecified: 'var(--graphite-300)',
}

// Recharts renders tooltips into an inline-styled div, so Tailwind's dark:
// variants cannot reach them. The custom properties are defined per theme in
// src/styles.css; the literal fallbacks only apply if that stylesheet is absent.
const TOOLTIP_CONTENT_STYLE = {
  backgroundColor: 'var(--tooltip-bg, #fff)',
  borderColor: 'var(--tooltip-border, #e2e8f0)',
  color: 'var(--tooltip-fg, #0f172a)',
  borderRadius: '8px',
} as const

function formatDate(dateStr: string, locale: string): string {
  const date = new Date(dateStr)
  return date.toLocaleDateString(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

function formatShortDate(dateStr: string, locale: string): string {
  const date = new Date(dateStr)
  return date.toLocaleDateString(locale, { weekday: 'short' })
}

export function ChangeOrdersChart({ data }: { data: Array<WeeklyDataPoint> }) {
  const { t, i18n } = useTranslation(dashboard_i18n_namespace)
  const locale = i18n.resolvedLanguage ?? 'en'
  const total = data.reduce((sum, d) => sum + d.count, 0)

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{t('changeOrdersOpened')}</CardTitle>
        <CardDescription>{t('lastSevenDays', { total })}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-[200px]">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart
              data={data}
              margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
              <XAxis
                dataKey="date"
                tickFormatter={(value) => formatShortDate(value, locale)}
                tick={{ fill: 'currentColor', fontSize: 12 }}
                className="text-fg-secondary"
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: 'currentColor', fontSize: 12 }}
                className="text-fg-secondary"
              />
              <Tooltip
                labelFormatter={(value) => formatDate(String(value), locale)}
                contentStyle={TOOLTIP_CONTENT_STYLE}
              />
              <Bar
                dataKey="count"
                fill="var(--accent)"
                radius={[4, 4, 0, 0]}
                name={t('changeOrdersSeries')}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  )
}

export function PartsReleasedChart({ data }: { data: Array<WeeklyDataPoint> }) {
  const { t, i18n } = useTranslation(dashboard_i18n_namespace)
  const locale = i18n.resolvedLanguage ?? 'en'
  const total = data.reduce((sum, d) => sum + d.count, 0)

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{t('partsReleased')}</CardTitle>
        <CardDescription>{t('lastSevenDays', { total })}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-[200px]">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart
              data={data}
              margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
              <XAxis
                dataKey="date"
                tickFormatter={(value) => formatShortDate(value, locale)}
                tick={{ fill: 'currentColor', fontSize: 12 }}
                className="text-fg-secondary"
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: 'currentColor', fontSize: 12 }}
                className="text-fg-secondary"
              />
              <Tooltip
                labelFormatter={(value) => formatDate(String(value), locale)}
                contentStyle={TOOLTIP_CONTENT_STYLE}
              />
              <Bar
                dataKey="count"
                fill="var(--success)"
                radius={[4, 4, 0, 0]}
                name={t('partsReleasedSeries')}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  )
}

export function PartTypeChart({ data }: { data: Array<CategoryDataPoint> }) {
  const { t } = useTranslation(dashboard_i18n_namespace)
  const total = data.reduce((sum, d) => sum + d.value, 0)

  if (total === 0) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">{t('partsByType')}</CardTitle>
          <CardDescription>{t('partsByTypeDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-[200px] flex items-center justify-center text-fg-muted">
            {t('noPartsData')}
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{t('partsByType')}</CardTitle>
        <CardDescription>{t('totalParts', { total })}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-[200px]">
          <ResponsiveContainer width="100%" height={200}>
            <PieChart>
              <Pie
                data={data}
                cx="50%"
                cy="50%"
                innerRadius={40}
                outerRadius={65}
                paddingAngle={2}
                dataKey="value"
              >
                {data.map((_, index) => (
                  <Cell
                    key={`cell-${index}`}
                    fill={PART_TYPE_COLORS[index % PART_TYPE_COLORS.length]}
                  />
                ))}
              </Pie>
              <Tooltip
                contentStyle={TOOLTIP_CONTENT_STYLE}
                formatter={(value) => [
                  t('partsValue', { value: String(value) }),
                  '',
                ]}
              />
              <Legend
                wrapperStyle={{ fontSize: 12 }}
                formatter={(value: string) => {
                  const item = data.find((d) => d.name === value)
                  const percent = item
                    ? ((item.value / total) * 100).toFixed(0)
                    : 0
                  // Recharts paints legend text in the series colour; keep
                  // the swatch coloured and the words readable.
                  return (
                    <span className="text-fg-secondary">
                      {value} ({percent}%)
                    </span>
                  )
                }}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  )
}

export function TasksByPriorityChart({
  data,
}: {
  data: Array<CategoryDataPoint>
}) {
  const { t } = useTranslation(dashboard_i18n_namespace)
  const total = data.reduce((sum, d) => sum + d.value, 0)

  // Sort by priority order
  const priorityOrder = ['high', 'medium', 'low', 'Unspecified']
  const sortedData = [...data].sort((a, b) => {
    const aIndex = priorityOrder.indexOf(a.name.toLowerCase())
    const bIndex = priorityOrder.indexOf(b.name.toLowerCase())
    return (aIndex === -1 ? 999 : aIndex) - (bIndex === -1 ? 999 : bIndex)
  })

  if (total === 0) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">{t('openTasksByPriority')}</CardTitle>
          <CardDescription>{t('openTasksDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-[200px] flex items-center justify-center text-fg-muted">
            {t('noOpenTasks')}
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{t('openTasksByPriority')}</CardTitle>
        <CardDescription>{t('openTasks', { total })}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-[200px]">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart
              data={sortedData}
              layout="vertical"
              margin={{ top: 10, right: 30, left: 60, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
              <XAxis
                type="number"
                allowDecimals={false}
                tick={{ fill: 'currentColor', fontSize: 12 }}
                className="text-fg-secondary"
              />
              <YAxis
                dataKey="name"
                type="category"
                tick={{ fill: 'currentColor', fontSize: 12 }}
                className="text-fg-secondary"
                width={50}
              />
              <Tooltip contentStyle={TOOLTIP_CONTENT_STYLE} />
              <Bar
                dataKey="value"
                name={t('tasksSeries')}
                radius={[0, 4, 4, 0]}
              >
                {sortedData.map((entry, index) => (
                  <Cell
                    key={`cell-${index}`}
                    fill={
                      PRIORITY_COLORS[entry.name.toLowerCase()] ||
                      PRIORITY_COLORS['Unspecified']
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  )
}

export function DashboardCharts({
  changeOrdersWeekly,
  partsReleasedWeekly,
  partsByType,
  tasksByPriority,
}: DashboardChartsProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <ChangeOrdersChart data={changeOrdersWeekly} />
      <PartsReleasedChart data={partsReleasedWeekly} />
      <PartTypeChart data={partsByType} />
      <TasksByPriorityChart data={tasksByPriority} />
    </div>
  )
}
