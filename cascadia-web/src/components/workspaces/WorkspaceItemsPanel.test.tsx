// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Where the items of a workspace lead: to the workspace's version of them.
 *
 * A link to a branch's copy that does not say which branch opens main's.
 *
 * Run: npx vitest run cascadia-web/src/components/workspaces/WorkspaceItemsPanel.test.tsx
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { WorkspaceItemsPanel } from './WorkspaceItemsPanel'
import { AlertDialogProvider } from '@/hooks/useAlertDialog'
import { ToastProvider } from '@/hooks/useToast'

const row = (itemNumber: string, otherDesign: boolean) => ({
  id: `row-${itemNumber}`,
  itemId: `copy-of-${itemNumber}`,
  itemMasterId: `master-${itemNumber}`,
  itemNumber,
  itemName: itemNumber,
  itemType: 'Document',
  revision: '-0a1b2c3d',
  state: 'Draft',
  changeType: 'modified',
  checkedOutBy: null,
  checkedOutAt: null,
  otherDesign,
})
vi.mock('@/api/client', () => ({
  apiFetch: vi.fn(() =>
    Promise.resolve({
      data: { items: [row('DOC-1', false), row('DOC-2', true)] },
    }),
  ),
}))

it('opens an item on the workspace, and one of another design where it is', async () => {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <WorkspaceItemsPanel workspaceId="the-workspace" />,
    }),
    history: createMemoryHistory(),
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <AlertDialogProvider>
          <RouterProvider router={router} />
        </AlertDialogProvider>
      </ToastProvider>
    </QueryClientProvider>,
  )
  const link = (name: string) =>
    screen.findByRole('link', { name }).then((a) => a.getAttribute('href'))
  expect(await link('DOC-1')).toBe(
    '/documents/copy-of-DOC-1?branch=the-workspace',
  )
  expect(await link('DOC-2')).toBe('/documents/copy-of-DOC-2')
})
