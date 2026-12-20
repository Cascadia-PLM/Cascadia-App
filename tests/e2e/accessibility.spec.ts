// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Accessibility E2E gate: axe-core over representative pages.
 *
 * Two audits (836 findings, then the last 13 distinct problems) cleared every
 * WCAG 2.1 A and AA rule axe checks, over 76 pages in light and dark. This
 * keeps it there. The pages are one of each kind rather than all of them: a
 * list, a detail page in view and in edit mode, the create forms (where most
 * of the last findings were), a design page and an admin page. A new screen
 * built from the same components is covered by these; a new kind of screen
 * belongs in the list.
 *
 * Each page is checked in both themes, because contrast is a per-theme
 * property: a token that reads at 4.5:1 on white can fail on the dark canvas.
 *
 * A failure prints each rule with the elements it matched. Fix the markup;
 * do not add the rule to a skip list.
 */

import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { AUTH_STATE_PATH } from './config'
import { seedFreshDesign } from './seed'
import {
  seedPart,
  seedRequirement,
  uniqueItemNumber,
} from './helpers/test-data'
import type { Page } from '@playwright/test'

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
const THEMES = ['light', 'dark'] as const

interface AuditPage {
  name: string
  path: () => string
  /** Open the page's edit mode before checking. */
  edit?: boolean
}

let designId = ''
let partId = ''
let requirementId = ''

const PAGES: Array<AuditPage> = [
  { name: 'dashboard', path: () => '/' },
  { name: 'parts list', path: () => '/parts' },
  { name: 'part detail', path: () => `/parts/${partId}` },
  { name: 'part detail, editing', path: () => `/parts/${partId}`, edit: true },
  { name: 'new part', path: () => '/parts/new' },
  { name: 'new document', path: () => '/documents/new' },
  { name: 'requirement detail', path: () => `/requirements/${requirementId}` },
  { name: 'new requirement', path: () => '/requirements/new' },
  { name: 'new issue', path: () => '/issues/new' },
  { name: 'new task', path: () => '/tasks/new' },
  { name: 'new software', path: () => '/software/new' },
  { name: 'new tool', path: () => '/tools/new' },
  { name: 'new work instruction', path: () => '/work-instructions/new' },
  { name: 'design', path: () => `/designs/${designId}` },
  { name: 'design, editing', path: () => `/designs/${designId}`, edit: true },
  { name: 'admin item type', path: () => '/admin/item-types/Part' },
]

async function openPage(page: Page, target: AuditPage) {
  await page.goto(target.path())
  await expect(page.getByRole('main')).toBeVisible()
  // Let the queries settle so the check sees the page, not its skeleton. A
  // page with a live stream never goes idle; the cap keeps that from hanging.
  await page
    .waitForLoadState('networkidle', { timeout: 10000 })
    .catch(() => undefined)
  if (target.edit) {
    await page.getByRole('button', { name: /^edit/i }).first().click()
    await expect(
      page.getByRole('button', { name: /^(save|cancel)/i }).first(),
    ).toBeVisible()
  }
}

test.describe('Accessibility', () => {
  // One worker for the file, so the data is seeded once rather than per worker.
  test.describe.configure({ mode: 'default' })

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: AUTH_STATE_PATH })
    const page = await context.newPage()
    const design = await seedFreshDesign(page, 'A11y')
    designId = design.id
    partId = (
      await seedPart(page, design.id, {
        itemNumber: uniqueItemNumber('A11Y-P'),
        name: 'Accessibility audit part',
      })
    ).id
    requirementId = (
      await seedRequirement(page, design.id, {
        itemNumber: uniqueItemNumber('A11Y-R'),
        name: 'Accessibility audit requirement',
      })
    ).id
    await context.close()
  })

  for (const target of PAGES) {
    test(`${target.name} has no WCAG 2.1 AA violations`, async ({ page }) => {
      for (const theme of THEMES) {
        await page.addInitScript((value) => {
          localStorage.setItem('theme', value)
        }, theme)
        await openPage(page, target)

        const { violations } = await new AxeBuilder({ page })
          .withTags(WCAG_TAGS)
          .analyze()

        const report = violations.map((violation) => ({
          rule: violation.id,
          help: violation.help,
          elements: violation.nodes.map((node) => node.target.join(' ')),
        }))
        expect(report, `${theme} theme`).toEqual([])
      }
    })
  }
})
