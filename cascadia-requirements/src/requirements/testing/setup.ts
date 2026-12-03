// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Per-file setup for this module's suites, run before core's own — and for
 * the suites of any package that builds on Requirements, which list this
 * file ahead of their own setup (`vitest.config.ts`).
 *
 * Core's suite runs without any module, as core must. This one needs what a
 * deployment has: the module's definitions in core's tables before a core
 * file is evaluated, then its data layer, then the one meeting point the
 * composition root joins — gap analysis asks manufacturing for a design's
 * EBOM-to-MBOM mapping. The order of the imports is the order `cascadia-app`
 * keeps in its entry points.
 */

import './define'
import { registerRequirementsData } from '../../register.server'
import { MbomService } from '@/services/MbomService'
import { registerMbomMapping } from '@/services/mbom-mapping'

registerRequirementsData()
registerMbomMapping((designId, partIds) =>
  MbomService.mappingFor(designId, partIds),
)
