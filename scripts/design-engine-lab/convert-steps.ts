// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Queue the viewer conversion of every STEP in the lab database that has none.
 *
 *   node scripts/app-tsx.mjs scripts/design-engine-lab/convert-steps.ts [--dry]
 *
 * Materialization queues these itself; this is for designs materialized
 * before it did, or while no CAD converter was running. A STEP counts as
 * converted when its item already holds a GLB or STL. Needs RabbitMQ, and the
 * CAD converter (`cascadia-workers-cad`) to do the work.
 */

async function main() {
  const appRoot = '../../cascadia-app/src'
  const { registerModules } = await import(`${appRoot}/modules.server`)
  registerModules()
  const { db } = await import('@cascadia/api/db')
  const { vaultFiles } = await import('@cascadia/api/db/schema/vault')
  const { items } = await import('@cascadia/api/db/schema/items')
  const { JobService } = await import('@cascadia/api/jobs/JobService')
  const { cadJobOutputFormats, configuredCadOutputFormats } =
    await import('@cascadia/api/jobs/definitions/conversion/types')
  const { and, eq, isNull } = await import('drizzle-orm')

  const rows = await db
    .select({
      id: vaultFiles.id,
      itemId: vaultFiles.itemId,
      branchId: vaultFiles.branchId,
      fileName: vaultFiles.fileName,
      uploadedBy: vaultFiles.uploadedBy,
    })
    .from(vaultFiles)
    .innerJoin(items, eq(items.id, vaultFiles.itemId))
    .where(and(isNull(vaultFiles.deletedAt), isNull(items.deletedAt)))

  const viewable = new Set(
    rows.filter((r) => /\.(glb|stl)$/i.test(r.fileName)).map((r) => r.itemId),
  )
  const steps = rows.filter(
    (r) => /\.(step|stp)$/i.test(r.fileName) && !viewable.has(r.itemId),
  )
  console.log(
    `${steps.length} STEP file(s) with no viewable, of ${rows.length} files on live items`,
  )
  if (process.argv.includes('--dry')) return

  const outputFormats = cadJobOutputFormats(configuredCadOutputFormats(), false)
  let queued = 0
  for (const step of steps) {
    if (!step.itemId || !step.uploadedBy) continue
    await JobService.submit(
      'conversion.cad.step-to-stl',
      {
        vaultFileId: step.id,
        itemId: step.itemId,
        outputBranchId: step.branchId ?? null,
        outputFormats,
        meshQuality: 'standard',
        decompose: false,
        userId: step.uploadedBy,
      },
      step.uploadedBy,
      { itemId: step.itemId },
    )
    queued++
  }
  console.log(`queued ${queued} conversion(s)`)
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error)
    process.exit(1)
  })
