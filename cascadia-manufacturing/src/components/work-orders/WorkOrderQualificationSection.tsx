// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { Slot } from '@/ui/slot-registry'
import '@/ui/manufacturing-slots'
import { workOrderQualificationQuery } from '@/query/manufacturing-queries'

/**
 * A work order's qualification: the materials nobody certified, and beneath
 * them whatever a module package renders from the rollup — the Requirements
 * module's "were the requirements satisfied?" table, when it is present.
 */
export function WorkOrderQualificationSection({
  workOrderId,
}: {
  workOrderId: string
}) {
  const { data } = useQuery(workOrderQualificationQuery(workOrderId))

  const gaps = data?.gaps ?? []

  return (
    <div className="space-y-4">
      {gaps.length > 0 && (
        <Card className="border-amber-300 dark:border-amber-700">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4" />
              Uncertified materials
            </CardTitle>
            <CardDescription>
              Consumed instances with no certification on record — attach certs
              on the instance page
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {gaps.map((gap) => (
                <Link
                  key={gap.physicalPartItemId}
                  to="/physical-parts/$id"
                  params={{ id: gap.physicalPartItemId }}
                >
                  <Badge
                    variant="outline"
                    className="border-amber-400 font-mono dark:border-amber-600"
                  >
                    {gap.partItemNumber}{' '}
                    {gap.serialNumber
                      ? `SN ${gap.serialNumber}`
                      : `Lot ${gap.lotNumber}`}
                  </Badge>
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {gaps.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Every consumed instance carries certification.
        </p>
      )}

      <Slot
        name="work-order-qualification-sections"
        props={{ workOrderId, rows: data?.rows ?? [] }}
      />
    </div>
  )
}
