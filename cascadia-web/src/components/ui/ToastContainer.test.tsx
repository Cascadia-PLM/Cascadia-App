// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A refusal is shown while the dialog that asked is still open. Reading it and
 * putting it away must not cost what was typed there.
 *
 * Run: npx vitest run cascadia-web/src/components/ui/ToastContainer.test.tsx
 */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './Dialog'
import { ToastContainer } from './ToastContainer'
import { ToastProvider, useToast } from '@/hooks/useToast'

function Form() {
  const [open, setOpen] = useState(true)
  const { addToast } = useToast()
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogTitle>Pull in</DialogTitle>
        <DialogDescription>A part of another design</DialogDescription>
        <button
          onClick={() =>
            addToast({ title: 'Refused', variant: 'destructive', duration: 0 })
          }
        >
          Send
        </button>
      </DialogContent>
    </Dialog>
  )
}

/** A mouse click, and what a dialog does about one once it is over. */
async function press(element: Element) {
  await act(async () => {
    fireEvent.pointerDown(element, { button: 0 })
    fireEvent.pointerUp(element, { button: 0 })
    fireEvent.click(element)
    await vi.runAllTimersAsync()
  })
}

describe('a notification while a dialog is open', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    render(
      <ToastProvider>
        <Form />
        <ToastContainer />
      </ToastProvider>,
    )
    // Radix listens for presses outside only once the opening one is over
    act(() => vi.runAllTimers())
    await press(screen.getByRole('button', { name: 'Send' }))
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('can be put away without closing the dialog', async () => {
    await press(screen.getByRole('button', { name: 'Dismiss notification' }))

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('dialog')).toBeTruthy()

    // ... which a press beside both still does
    await press(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is not hidden from a screen reader', () => {
    // `getByRole` leaves out what is under `aria-hidden`
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})
