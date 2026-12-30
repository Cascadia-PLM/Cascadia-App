// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What every sheet-import route shares: its OpenAPI description, the checks a
 * design-scoped import makes before it is queued, and the template response.
 *
 * Apart from the router so a module package's import route can use them
 * without importing the router itself — which would build it, and read its
 * mount point, before the module had registered anything.
 */

import type { ItemFieldConfig } from '@cascadia/commons/import'
import type { OpenApiMetadata } from '@/api/openapi-helpers'
import { generateXlsxTemplate } from '@/import/xlsx-template'
import { DesignService } from '@/services/DesignService'
import { resolveEditContext } from '@/services/system-edit'
import { ValidationError } from '@/errors'
import { requireBranchAccess, requireDesignAccess } from '@/auth/access'
import { requireRole } from '@/auth/server'
import { jobAcceptedSchema } from '@/jobs/accepted'

export function importOpenApi(
  what: string,
  resultName: string,
): OpenApiMetadata {
  return {
    summary: `Import ${what} from a sheet`,
    description:
      `Queues the import as a background job and answers 202 with its id. ` +
      `Poll \`GET /api/v1/jobs/{id}\` (also given in the \`Location\` header) ` +
      `for its status and progress; once it completes, the job's \`result\` ` +
      `is the import's row-by-row outcome (\`${resultName}\`). There is no ` +
      `row limit. Runs on the jobs worker: answers 503 when the job queue ` +
      `cannot be reached.`,
    responses: {
      202: { schema: jobAcceptedSchema, description: 'Import queued' },
    },
  }
}

/**
 * The checks every design-scoped import makes before it is queued.
 *
 * A post-release design takes changes only through a branch, so an import
 * into one without a branch is refused here rather than failing every row on
 * the worker. `importAsReleased` records an existing formal release and so
 * writes to main, which is why it may not name a branch at all.
 */
export async function authorizeDesignImport(
  request: Request,
  userId: string,
  body: {
    designId: string
    branchId?: string
    bypassBranchProtection: boolean
    importAsReleased: boolean
  },
): Promise<void> {
  const { designId, branchId, bypassBranchProtection, importAsReleased } = body

  if (importAsReleased && branchId) {
    throw new ValidationError(
      'Existing formal releases must be imported directly to main; do not provide a branch ID',
    )
  }

  await requireDesignAccess(userId, designId)
  if (branchId) {
    await requireBranchAccess(userId, branchId)
    await resolveEditContext(designId, branchId)
  }

  // Bypass branch protection requires Administrator role
  if (bypassBranchProtection || importAsReleased) {
    await requireRole(request, 'Administrator')
  }

  const designStatus = await DesignService.getProtectionStatus(designId)
  const isPostRelease = designStatus.phase === 'post-release'
  if (
    isPostRelease &&
    !bypassBranchProtection &&
    !importAsReleased &&
    !branchId
  ) {
    throw new ValidationError('Branch ID is required for post-release designs')
  }
}

/**
 * One template response for every item-type endpoint: a header row plus
 * an example row built from the field config, as CSV (default) or a real
 * XLSX workbook. `format=xlsx` used to silently return CSV; the parameter
 * now means what it says, and an unknown format is a 400 rather than a
 * silent fallback — this surface freezes at v0.5.
 */
export async function templateResponse(
  fields: Array<ItemFieldConfig>,
  resource: string,
  format: string,
): Promise<Response> {
  if (format === 'xlsx') {
    const buffer = await generateXlsxTemplate(fields, `${resource} import`)
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${resource}-import-template.xlsx"`,
      },
    })
  }

  if (format !== 'csv') {
    throw new ValidationError(`Unsupported template format: ${format}`)
  }

  const escapeCsv = (val: string) =>
    val.includes(',') || val.includes('"') || val.includes('\n')
      ? `"${val.replace(/"/g, '""')}"`
      : val
  const csvContent = [
    fields.map((field) => field.label).join(','),
    fields.map((field) => escapeCsv(field.example || '')).join(','),
  ].join('\n')

  return new Response(csvContent, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="${resource}-import-template.csv"`,
    },
  })
}
