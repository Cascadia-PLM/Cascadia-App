// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Design Sessions List Route
 *
 * Lists the current user's collaborative design engine sessions and lets
 * them resume any one (navigating to /designs/collaborative/$sessionId).
 * URL: /designs/collaborative
 */

import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import type { DesignSessionRow } from '@/components/design-engine/SessionsTable'
import { SessionsTable } from '@/components/design-engine/SessionsTable'
import { PageContainer, PageHeader } from '@/components/layout'
import { designSessionListQuery } from '@/query/options/design-engine'
import { programListQuery } from '@/query'

export const Route = createFileRoute('/designs/collaborative/')({
  component: DesignSessionsListPage,
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      queryClient.ensureQueryData(designSessionListQuery()),
      queryClient.ensureQueryData(programListQuery()),
    ])
  },
})

function DesignSessionsListPage() {
  const { data: sessionRows = [] } = useQuery(designSessionListQuery())
  const { data: programs = [] } = useQuery(programListQuery())

  // The sessions endpoint returns `programId` only; the table renders the
  // program's code and name, so join them from the programs list here.
  const sessions = useMemo<Array<DesignSessionRow>>(() => {
    const byId = new Map(programs.map((p) => [p.id, p]))
    return sessionRows.map((session) => {
      const program = session.programId
        ? byId.get(session.programId)
        : undefined
      return {
        ...session,
        programCode: program?.code,
        programName: program?.name,
      }
    })
  }, [sessionRows, programs])

  return (
    <PageContainer>
      <PageHeader title="Design Sessions" />

      <SessionsTable items={sessions} />
    </PageContainer>
  )
}
