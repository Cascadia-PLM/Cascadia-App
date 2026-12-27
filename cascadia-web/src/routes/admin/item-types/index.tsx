// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import {
  AlertCircle,
  CheckCircle,
  Cog,
  Edit,
  Package,
  RefreshCw,
  Settings,
} from 'lucide-react'
import { getItemTypeDescription, getItemTypeLabel } from '@/items/item-type-ui'
import { PageContainer } from '@/components/layout'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { itemTypeConfigListQuery, useInvalidateResources } from '@/query'
import { apiFetch } from '@/api/client'

export const Route = createFileRoute('/admin/item-types/')({
  component: ItemTypesConfigPage,
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(itemTypeConfigListQuery()),
})

function ItemTypesConfigPage() {
  const invalidate = useInvalidateResources()
  const {
    data: configs = [],
    isPending,
    error: loadError,
  } = useQuery(itemTypeConfigListQuery())
  const [error, setError] = useState<string | null>(null)
  const [reloading, setReloading] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const handleReloadConfigs = async () => {
    setReloading(true)
    setError(null)
    setSuccessMessage(null)

    try {
      await apiFetch('/api/v1/admin/reload-config', { method: 'POST' })

      await invalidate('admin')
      setSuccessMessage('Configurations reloaded successfully')
      setTimeout(() => setSuccessMessage(null), 5000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setReloading(false)
    }
  }

  if (isPending) {
    return (
      <PageContainer>
        <p className="text-fg-secondary">Loading configurations...</p>
      </PageContainer>
    )
  }

  const errorMessage = error ?? loadError?.message ?? null

  return (
    <PageContainer>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Settings className="w-5 h-5 text-fg-secondary" />
          <div>
            <h1 className="text-xl font-semibold text-fg">
              Item Type Configuration
            </h1>
            <p className="text-sm text-fg-muted mt-0.5">
              Assign the lifecycle that governs each item type
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant="secondary">
            {configs.length} {configs.length === 1 ? 'Type' : 'Types'}
          </Badge>
          <Button
            variant="outline"
            onClick={handleReloadConfigs}
            disabled={reloading}
          >
            <RefreshCw
              className={`w-4 h-4 mr-2 ${reloading ? 'animate-spin' : ''}`}
            />
            {reloading ? 'Reloading...' : 'Reload All'}
          </Button>
        </div>
      </div>

      {/* Error message */}
      {errorMessage && (
        <div className="bg-danger-soft border border-danger-border text-danger-fg px-4 py-3 rounded">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            {errorMessage}
          </div>
        </div>
      )}

      {/* Success message */}
      {successMessage && (
        <div className="bg-success-soft border border-success-border text-success-fg px-4 py-3 rounded">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4" />
            {successMessage}
          </div>
        </div>
      )}

      {/* Info card */}
      <Card className="bg-accent-soft border-accent">
        <CardContent className="pt-6">
          <div className="flex items-start gap-3">
            <Cog className="w-5 h-5 text-accent-fg mt-0.5" />
            <div className="space-y-2 text-sm">
              <p className="text-accent-fg">
                <strong>Code-First Configuration:</strong> Item types are
                defined in code with TypeScript type safety — their names,
                fields, relationships and numbering ship with the release. Which
                lifecycle governs a type is the runtime setting, and it takes
                effect immediately.
              </p>
              <p className="text-accent-fg">
                Access is granted by role rather than per item type; see{' '}
                <Link to="/admin/roles" className="underline">
                  Roles
                </Link>
                .
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Item type cards */}
      <div className="grid gap-6 md:grid-cols-2">
        {configs.map((config) => (
          <Card key={config.itemType}>
            <CardHeader>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <Package className="w-5 h-5 text-fg-secondary" />
                  <div>
                    <CardTitle>{getItemTypeLabel(config.itemType)}</CardTitle>
                    <CardDescription>
                      {getItemTypeDescription(config.itemType)}
                    </CardDescription>
                    <p className="text-xs text-fg-subtle">
                      Type: <code className="text-xs">{config.itemType}</code>
                    </p>
                  </div>
                </div>
                <Link
                  to="/admin/item-types/$itemType"
                  params={{ itemType: config.itemType }}
                >
                  <Button variant="outline" size="sm">
                    <Edit className="w-4 h-4 mr-2" />
                    Configure
                  </Button>
                </Link>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Status badges */}
              <div className="flex gap-2">
                <Badge variant="secondary">Code Definition</Badge>
                {config.hasRuntimeConfig && (
                  <Badge
                    variant="plain"
                    className="bg-success-soft text-success-fg"
                  >
                    Runtime Override
                    {config.runtimeConfig &&
                      ` (v${config.runtimeConfig.version})`}
                  </Badge>
                )}
              </div>

              {/* Relationships */}
              <div>
                <h4 className="text-sm font-semibold text-fg-secondary mb-2">
                  Relationships ({config.mergedConfig.relationships.length}):
                </h4>
                <p className="text-sm text-fg-secondary">
                  {config.mergedConfig.relationships
                    .map((rel) => rel.label)
                    .join(', ') || 'None defined'}
                </p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {configs.length === 0 && (
        <Card className="text-center py-12">
          <CardContent>
            <Package className="w-12 h-12 mx-auto text-fg-subtle mb-4" />
            <h3 className="text-lg font-semibold text-fg-secondary">
              No Item Types Found
            </h3>
            <p className="text-fg-muted mt-2">
              Item types should be registered in code. Check the server logs for
              registration errors.
            </p>
          </CardContent>
        </Card>
      )}
    </PageContainer>
  )
}
