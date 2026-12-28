// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Shield, Users } from 'lucide-react'
import { adminRoles_i18n_namespace } from './roles.i18n'
import { useResourceEnabled } from '@/hooks/useFeatureModules'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { roleListQuery } from '@/query'

export const Route = createFileRoute('/admin/roles')({
  component: RolesPage,
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(roleListQuery()),
})

function RolesPage() {
  const { t } = useTranslation(adminRoles_i18n_namespace)
  const resourceEnabled = useResourceEnabled()
  const { data: roles = [], isPending, error } = useQuery(roleListQuery())

  if (isPending) {
    return (
      <div className="min-h-screen bg-canvas p-6">
        <div className="flex items-center gap-2 mb-6">
          <Shield size={32} className="text-accent-fg" />
          <h1 className="text-xl font-semibold text-fg">
            {t('roleManagement')}
          </h1>
        </div>
        <p className="text-fg-muted">{t('loadingRoles')}</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="min-h-screen bg-canvas p-6">
        <div className="flex items-center gap-2 mb-6">
          <Shield size={32} className="text-accent-fg" />
          <h1 className="text-xl font-semibold text-fg">
            {t('roleManagement')}
          </h1>
        </div>
        <div className="bg-danger-soft border border-danger-border text-danger-fg px-4 py-3 rounded">
          {error.message}
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-canvas p-6">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-2">
          <Shield size={32} className="text-accent-fg" />
          <h1 className="text-xl font-semibold text-fg">
            {t('roleManagement')}
          </h1>
        </div>
        <Badge variant="secondary">
          {t('roleCount', { count: roles.length })}
        </Badge>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {roles.map((role) => (
          <Card key={role.id} className="p-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <h3 className="text-xl font-semibold mb-2">{role.name}</h3>
                <p className="text-sm text-fg-muted">
                  {role.description || t('noDescription')}
                </p>
              </div>
              <Users size={20} className="text-fg-muted" />
            </div>

            <div className="space-y-3">
              <div>
                <h4 className="text-sm font-semibold text-fg mb-2">
                  {t('permissions')}
                </h4>
                <div className="space-y-2">
                  {role.permissions ? (
                    Object.entries(role.permissions)
                      .filter(([resource]) => resourceEnabled(resource))
                      .map(([resource, actions]) => (
                        <div key={resource} className="text-sm">
                          <span className="font-medium text-fg capitalize">
                            {resource.replace('_', ' ')}:
                          </span>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {actions.map((action) => (
                              <Badge
                                key={action}
                                variant="secondary"
                                className="text-xs"
                              >
                                {action}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      ))
                  ) : (
                    <p className="text-sm text-fg-muted">
                      {t('noPermissionsDefined')}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <div className="mt-8 p-4 bg-surface-muted border border-border-strong rounded">
        <h3 className="font-semibold text-fg mb-2">{t('roleDefinitions')}</h3>
        <ul className="text-sm text-fg-secondary space-y-1">
          <li>
            <strong className="text-fg">{t('administratorLabel')}</strong>{' '}
            {t('administratorDescription')}
          </li>
          <li>
            <strong className="text-fg">{t('powerUserLabel')}</strong>{' '}
            {t('powerUserDescription')}
          </li>
          <li>
            <strong className="text-fg">{t('approverLabel')}</strong>{' '}
            {t('approverDescription')}
          </li>
          <li>
            <strong className="text-fg">{t('userLabel')}</strong>{' '}
            {t('userDescription')}
          </li>
          <li>
            <strong className="text-fg">{t('viewOnlyLabel')}</strong>{' '}
            {t('viewOnlyDescription')}
          </li>
        </ul>
      </div>
    </div>
  )
}
