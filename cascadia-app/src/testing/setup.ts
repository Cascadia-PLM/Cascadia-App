// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Per-file setup for the suites that live in the app: the ones that exercise
 * two modules at once.
 *
 * A module's own suite runs with that module and core. A behaviour that only
 * exists where two modules meet — a work order's qualification against
 * requirements, gap analysis over an MBOM — belongs to neither package,
 * because neither imports the other. The app is the composition root that
 * joins them, so its suite is where they are tested joined: every module's
 * definitions first, then every data layer and the joins, exactly as
 * `scripts/with-modules.ts` loads them.
 */

import '../modules.definitions'
import { registerModuleData } from '../modules.server'

registerModuleData()
