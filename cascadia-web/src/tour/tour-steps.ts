// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { tour_i18n_namespace } from './tour.i18n'
import type { DriveStep } from 'driver.js'
import { i18n } from '@/i18n'

export function getTourSteps(): Array<DriveStep> {
  const t = i18n.getFixedT(null, tour_i18n_namespace)

  return [
    // Step 1: Welcome (centered, no element)
    {
      popover: {
        title: t('welcomeTitle'),
        description: t('welcomeDescription'),
        align: 'center',
      },
    },

    // Step 2: Navigation Sidebar
    {
      element: '[data-testid="main-nav"]',
      popover: {
        title: t('sidebarTitle'),
        description: t('sidebarDescription'),
        side: 'right',
        align: 'start',
      },
    },

    // Step 3: Parts
    {
      element: '[data-testid="nav-parts"]',
      popover: {
        title: t('partsTitle'),
        description: t('partsDescription'),
        side: 'right',
        align: 'start',
      },
    },

    // Step 4: Documents
    {
      element: '[data-testid="nav-documents"]',
      popover: {
        title: t('documentsTitle'),
        description: t('documentsDescription'),
        side: 'right',
        align: 'start',
      },
    },

    // Step 5: Change Orders (signature feature)
    {
      element: '[data-testid="nav-change-orders"]',
      popover: {
        title: t('changeOrdersTitle'),
        description: t('changeOrdersDescription'),
        side: 'right',
        align: 'start',
      },
    },

    // Step 6: Programs
    {
      element: '[data-testid="nav-programs"]',
      popover: {
        title: t('programsAndDesignsTitle'),
        description: t('programsAndDesignsDescription'),
        side: 'right',
        align: 'start',
      },
    },

    // Step 7: Enterprise Search
    {
      element: '[data-testid="enterprise-search"]',
      popover: {
        title: t('searchTitle'),
        description: t('searchDescription'),
        side: 'bottom',
        align: 'center',
      },
    },

    // Step 8: Dashboard Stats
    {
      element: '[data-testid="dashboard-stats"]',
      popover: {
        title: t('dashboardTitle'),
        description: t('dashboardDescription'),
        side: 'bottom',
        align: 'start',
      },
    },

    // Step 9: Profile Dropdown
    {
      element: '[data-testid="profile-dropdown"]',
      popover: {
        title: t('profileTitle'),
        description: t('profileDescription'),
        side: 'bottom',
        align: 'end',
      },
    },

    // Step 10: Completion (centered, no element)
    {
      popover: {
        title: t('readyTitle'),
        description: t('readyDescription'),
        align: 'center',
      },
    },
  ]
}
