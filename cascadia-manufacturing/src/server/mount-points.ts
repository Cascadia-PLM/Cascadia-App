// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The API mount point this module opens for other modules.
 *
 * `/api/v1/physical-parts/:id/…`, two-segment paths only: what another
 * package keeps on a serialized unit or lot — requirement evidence, where
 * the Requirements module also runs. Neither package imports the other, so
 * the contribution is mounted from the composition root
 * (`cascadia-app/src/modules.server.ts`).
 */

declare module '@cascadia/api/api/route-registry' {
  interface PackageRouteMountPoints {
    'physical-parts': true
  }
}

export const PHYSICAL_PARTS_MOUNT = 'physical-parts'
