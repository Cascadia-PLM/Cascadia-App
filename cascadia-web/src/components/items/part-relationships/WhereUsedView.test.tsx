// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What the where-used tab claims when part of the answer was withheld.
 *
 * Whoever changes or retires a part reads this tab to see what that reaches.
 * The server leaves out the assemblies in programs the reader cannot open and
 * says only that there are some, so the tab must never present what is left as
 * all of it, an empty list least of all.
 *
 * Run: npx vitest run cascadia-web/src/components/items/part-relationships/WhereUsedView.test.tsx
 */

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { WhereUsedView } from './WhereUsedView'

const NOTICE = 'structure-restricted-notice'
const UNUSED = 'This item is not used in any assemblies.'

describe('where used', () => {
  it('says that some assemblies are not shown, and never that there are none', () => {
    render(<WhereUsedView nodes={[]} hasRestricted loading={false} />)

    expect(screen.queryByTestId(NOTICE)).not.toBeNull()
    expect(screen.queryByText(UNUSED)).toBeNull()
  })

  it('says there are none when there are none', () => {
    render(<WhereUsedView nodes={[]} hasRestricted={false} loading={false} />)

    expect(screen.queryByTestId(NOTICE)).toBeNull()
    expect(screen.queryByText(UNUSED)).not.toBeNull()
  })
})
