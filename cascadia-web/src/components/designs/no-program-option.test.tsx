// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Who is offered "No Program" for a design.
 *
 * A design in no program is open to every user, so the server lets only an
 * administrator take one out of its program, and only someone who may create
 * designs at large make one outside every program. The forms offer the choice
 * to the same people: offered to everybody, it ends in a refusal.
 *
 * Run: npx vitest run cascadia-web/src/components/designs/no-program-option.test.tsx
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DesignDetailsSection } from './DesignDetailsSection'
import { DesignForm } from './DesignForm'
import type { ComponentProps, ReactElement } from 'react'

const held = vi.hoisted(() => ({ permissions: new Set<string>() }))
vi.mock('@/hooks/usePermissions', () => ({
  usePermission: (resource: string, action: string) => ({
    allowed: held.permissions.has(`${resource}:${action}`),
    loading: false,
  }),
}))
vi.mock('@/api/client', () => ({
  apiFetch: vi.fn(() =>
    Promise.resolve({ data: { families: [], lifecycles: [] } }),
  ),
}))
vi.mock('@/hooks/useErrorHandler', () => ({
  useErrorHandler: () => ({ handleError: vi.fn(), showSuccess: vi.fn() }),
}))

type Detail = ComponentProps<typeof DesignDetailsSection>['design']
const PROGRAM = {
  id: 'a0000000-0000-4000-8000-000000000001',
  code: 'PRG',
  name: 'Program',
}
const programs = [PROGRAM] as ComponentProps<
  typeof DesignDetailsSection
>['programs']
const designIn = (programId: string | null) =>
  ({
    id: 'design-1',
    code: 'D-1',
    name: 'Design',
    designType: 'Engineering',
    programId,
  }) as Detail

const show = (element: ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      {element}
    </QueryClientProvider>,
  )

/** The details panel of a design, being edited. */
const panel = (programId: string | null) =>
  show(
    <DesignDetailsSection
      design={designIn(programId)}
      programs={programs}
      isEditing
      onEditEnd={vi.fn()}
      onUpdate={vi.fn()}
    />,
  )

/** The form of the edit page, or of a new design. */
const submitted = vi.fn()
const form = (design?: Detail, defaultProgramId?: string) =>
  show(
    <DesignForm
      design={design}
      programs={programs}
      defaultProgramId={defaultProgramId}
      onSubmit={submitted}
      onCancel={vi.fn()}
    />,
  )

/** What the program selector offers. */
function offered(): Array<string | null> {
  const selector = screen
    .getAllByRole('combobox')
    .find((box) => /program/i.test(box.textContent))
  if (!selector) throw new Error('no program selector')
  fireEvent.keyDown(selector, { key: 'ArrowDown' })
  return screen.getAllByRole('option').map((option) => option.textContent)
}

beforeEach(() => {
  held.permissions = new Set(['designs:update'])
  submitted.mockClear()
})

describe('taking a design out of its program', () => {
  const doors: Array<[string, (programId: string | null) => unknown]> = [
    ['the details panel', panel],
    ['the edit page', (programId) => form(designIn(programId))],
  ]

  it.each(doors)('is not offered in %s to somebody else', (_name, open) => {
    open(PROGRAM.id)
    expect(offered()).toEqual(['PRG - Program'])
  })

  it.each(doors)('is offered in %s to an administrator', (_name, open) => {
    held.permissions.add('system:manage')
    open(PROGRAM.id)
    expect(offered()).toEqual(['No Program', 'PRG - Program'])
  })

  it.each(doors)(
    'leaves a design that is in none as it is in %s',
    (_n, open) => {
      open(null)
      expect(offered()).toEqual(['No Program', 'PRG - Program'])
    },
  )
})

describe('a new design', () => {
  /** Fill in what every design needs, and send it. */
  const send = () => {
    fireEvent.change(screen.getByLabelText(/Design Name/), {
      target: { value: 'New' },
    })
    fireEvent.change(screen.getByLabelText(/Design Code/), {
      target: { value: 'NEW-1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create Design' }))
  }

  it('can be made in no program by someone who may create designs', () => {
    held.permissions.add('designs:create')
    form()
    expect(offered()).toEqual(['No Program', 'PRG - Program'])
  })

  it('has to be put into a program by everybody else', () => {
    form()
    expect(offered()).toEqual(['PRG - Program'])
  })

  it('is not sent without the program it has to have', async () => {
    form()
    send()
    expect(await screen.findByText('Choose a program')).toBeTruthy()
    expect(submitted).not.toHaveBeenCalled()
  })

  it('is sent with the program that was chosen', async () => {
    form(undefined, PROGRAM.id)
    send()
    await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1))
    expect(submitted.mock.calls[0]?.[0]).toMatchObject({
      programId: PROGRAM.id,
    })
  })

  it('is sent without one by someone who may leave it out', async () => {
    held.permissions.add('designs:create')
    form()
    send()
    await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1))
    expect(submitted.mock.calls[0]?.[0]).toMatchObject({ programId: null })
  })
})
