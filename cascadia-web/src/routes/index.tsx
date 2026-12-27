// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowRight,
  Box,
  Briefcase,
  GitBranch,
  Package,
  Plus,
} from 'lucide-react'
import type { Part } from '@cascadia/commons/items/types/part'
import { useTour } from '@/tour'
import { PageContainer, PageHeader } from '@/components/layout'
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import {
  dashboardChartsQuery,
  dashboardStatsQuery,
  itemCollectionQuery,
} from '@/query'
import { DashboardCharts } from '@/components/dashboard'
import { dashboard_i18n_namespace } from '@/components/dashboard/dashboard.i18n'
import { StateBadge } from '@/components/items/StateBadge'

const recentPartsQuery = () =>
  itemCollectionQuery<Part>({ itemType: 'Part' }, 5)

export const Route = createFileRoute('/')({
  component: DashboardPage,
  // Three independent widgets: one of them failing should degrade to an
  // empty tile, not blank the whole dashboard.
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      queryClient.ensureQueryData(recentPartsQuery()).catch(() => undefined),
      queryClient.ensureQueryData(dashboardStatsQuery()).catch(() => undefined),
      queryClient
        .ensureQueryData(dashboardChartsQuery())
        .catch(() => undefined),
    ])
  },
})

function DashboardPage() {
  const { t } = useTranslation(dashboard_i18n_namespace)
  const { data: parts = [] } = useQuery(recentPartsQuery())
  const { data: stats } = useQuery(dashboardStatsQuery())
  const { data: chartData } = useQuery(dashboardChartsQuery())
  const { triggerFirstTimeTour } = useTour()

  // Trigger guided tour for first-time users after login
  useEffect(() => {
    return triggerFirstTimeTour()
  }, [triggerFirstTimeTour])

  // Get recent parts (last 5)
  const recentParts = [...parts]
    .sort((a, b) => {
      const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0
      const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0
      return dateB - dateA
    })
    .slice(0, 5)

  const dashboardCards = [
    {
      title: t('parts'),
      description: t('partsDescription'),
      icon: <Package className="h-4 w-4" />,
      listHref: '/parts',
      createHref: '/parts/new',
      count: stats?.parts ?? 0,
    },
    {
      title: t('designs'),
      description: t('designsDescription'),
      icon: <Box className="h-4 w-4" />,
      listHref: '/designs',
      createHref: '/designs/new',
      count: stats?.designs ?? 0,
    },
    {
      title: t('programs'),
      description: t('programsDescription'),
      icon: <Briefcase className="h-4 w-4" />,
      listHref: '/programs',
      createHref: '/programs/new',
      count: stats?.programs ?? 0,
    },
    {
      title: t('changeOrders'),
      description: t('changeOrdersDescription'),
      icon: <GitBranch className="h-4 w-4" />,
      listHref: '/change-orders',
      createHref: '/change-orders/new',
      count: stats?.changeOrders ?? 0,
    },
  ]

  return (
    <PageContainer>
      <PageHeader title={t('dashboard')} />

      {/* Dashboard Cards */}
      <div
        className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4"
        data-testid="dashboard-stats"
      >
        {dashboardCards.map((card) => (
          <Card key={card.listHref}>
            <CardContent className="p-4">
              <div className="flex items-center gap-2 text-fg-secondary">
                <span className="text-fg-muted">{card.icon}</span>
                <Link
                  to={card.listHref}
                  className="text-sm font-medium text-fg hover:text-accent-fg"
                >
                  {card.title}
                </Link>
              </div>
              <div className="mt-2 flex items-end justify-between gap-2">
                <span className="text-2xl font-semibold tabular-nums text-fg">
                  {card.count}
                </span>
                <Link to={card.createHref}>
                  <Button variant="outline" size="sm">
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    {t('new')}
                  </Button>
                </Link>
              </div>
              <p className="mt-1 text-xs text-fg-muted">{card.description}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Charts Section */}
      <DashboardCharts
        changeOrdersWeekly={chartData?.changeOrdersWeekly ?? []}
        partsReleasedWeekly={chartData?.partsReleasedWeekly ?? []}
        partsByType={chartData?.partsByType ?? []}
        tasksByPriority={chartData?.tasksByPriority ?? []}
      />

      {/* Recent Parts */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t('recentParts')}</CardTitle>
              <CardDescription>{t('recentPartsDescription')}</CardDescription>
            </div>
            <Link to="/parts">
              <Button variant="ghost" size="sm">
                {t('viewAll')}
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {recentParts.length === 0 ? (
            <div className="text-center py-8">
              <Package className="w-12 h-12 mx-auto text-fg-subtle mb-4" />
              <p className="text-fg-secondary mb-4">{t('noPartsYet')}</p>
              <Link to="/parts">
                <Button>
                  <Plus className="w-4 h-4 mr-2" />
                  {t('createFirstPart')}
                </Button>
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
              {recentParts.map((part) => (
                <Link
                  key={part.id}
                  to="/parts/$id"
                  params={{ id: part.id! }}
                  className="block"
                >
                  <div className="flex items-center justify-between p-3 rounded-md border border-border-strong hover:border-accent transition-colors">
                    <div className="flex-1 min-w-0">
                      <div className="font-mono text-[13px] text-accent-fg truncate">
                        {part.itemNumber}
                      </div>
                      <div className="text-sm text-fg-secondary truncate">
                        {part.name}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 ml-2">
                      <StateBadge itemType="Part" state={part.state} />
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </PageContainer>
  )
}
