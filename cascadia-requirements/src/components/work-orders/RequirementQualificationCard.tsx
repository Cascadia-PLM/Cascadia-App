// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { ShieldCheck } from 'lucide-react'
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui'

/**
 * One requirement in scope for a work order, as the qualification rollup
 * reports it. Stated here rather than imported: the rollup is the
 * manufacturing module's, this module's qualification source is what fills
 * these rows, and neither package imports the other.
 */
export interface RequirementQualificationRow {
  requirementMasterId: string
  requirementItemId: string
  requirementNumber: string
  requirementName: string | null
  viaPartNumber: string | null
  satisfied: boolean
  evidence: Array<{
    physicalPartItemId: string
    serialNumber: string | null
    lotNumber: string | null
    note: string | null
  }>
}

/**
 * The answer to "were the requirements satisfied?": every requirement in
 * scope for a work order and the evidence linked to it. Rendered into the
 * work order page's qualification section, which hands it the rollup's rows.
 */
export function RequirementQualificationCard({
  rows,
}: {
  rows: ReadonlyArray<RequirementQualificationRow>
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4" />
          Qualification
        </CardTitle>
        <CardDescription>
          Requirements flowing into this build via the part and its consumed
          materials, satisfied where certification evidence is linked
        </CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-fg-muted">
            No requirements in scope — link requirements to the built part or
            material parts to see the rollup.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Requirement</TableHead>
                <TableHead>Via</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Evidence</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.requirementMasterId}>
                  <TableCell>
                    <span className="font-medium">{row.requirementNumber}</span>
                    {row.requirementName && (
                      <span className="ml-2 text-fg-muted">
                        {row.requirementName}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-fg-muted">
                    {row.viaPartNumber}
                  </TableCell>
                  <TableCell>
                    {row.satisfied ? (
                      <Badge
                        variant="plain"
                        className="bg-success-soft text-success-fg"
                      >
                        Satisfied
                      </Badge>
                    ) : (
                      <Badge
                        variant="plain"
                        className="bg-warning-soft text-warning-fg"
                      >
                        No evidence
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {row.evidence.map((ev) => (
                        <Link
                          key={ev.physicalPartItemId}
                          to="/physical-parts/$id"
                          params={{ id: ev.physicalPartItemId }}
                          title={ev.note ?? undefined}
                        >
                          <Badge variant="outline" className="font-mono">
                            {ev.serialNumber
                              ? `SN ${ev.serialNumber}`
                              : `Lot ${ev.lotNumber}`}
                          </Badge>
                        </Link>
                      ))}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
