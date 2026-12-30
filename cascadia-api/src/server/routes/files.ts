// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Hono } from 'hono'
import { z } from 'zod'
import {
  CATEGORY_SOURCES,
  FILE_CATEGORY_VALUES,
} from '@cascadia/commons/vault/file-categories'
import {
  PREVIEWABLE_EXTENSIONS,
  maxPreviewBytesFor,
  previewFormatFor,
} from '@cascadia/commons/vault/preview'
import {
  createAnnotationSchema,
  updateAnnotationSchema,
} from '@cascadia/commons/vault/annotations'
import { optionApplicabilitySchema } from '@cascadia/commons/types/variants'
import {
  resetNodeLinkSchema,
  setNodeLinkSchema,
} from '@cascadia/commons/vault/cad-nodes'
import {
  cadFileStructureSchema,
  resolvedCadFileStructureReferenceSchema,
} from '@cascadia/commons/vault/file-structure'
import { tagged } from '../adapter'
import { FileService } from '@/vault/services/FileService'
import { JobService } from '@/jobs/JobService'
import {
  cadJobOutputFormats,
  cadOutputFormatsSchema,
  configuredCadOutputFormats,
} from '@/jobs/definitions/conversion/types'
import { assertCadConversionEnabled } from '@/jobs/definitions/conversion/mode'
import { apiHandler, jsonResponse, parseQuery } from '@/api/handler'
import {
  FileTooLargeError,
  FileTypeNotAllowedError,
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from '@/errors'
import { requireFileAccess, requireItemAccess } from '@/auth/access'
import { requirePermission } from '@/auth/server'
import { AccessControlService } from '@/auth/AccessControlService'
import { mountRoutes } from '@/api/route-registry'
import {
  batchFileCheckinRequestSchema,
  batchFileCheckoutRequestSchema,
} from '@/api/schemas'
import { AnnotationService } from '@/vault/services/AnnotationService'
import { CadModelNodeService } from '@/vault/services/CadModelNodeService'
import { FileStructureService } from '@/vault/services/FileStructureService'
import { WATERMARK_POSITIONS } from '@/vault/pdf/watermark'
import {
  requireFileMutation,
  requireItemFileMutation,
} from '@/vault/file-mutation-policy'

const adapt = tagged('Files')

const CAD_EXTENSIONS = new Set(['.step', '.stp', '.iges', '.igs'])

/**
 * Turn an access failure into a per-file entry for the batch endpoints.
 *
 * The batch routes answer 200 / 207 / 400 over a list, so a file the caller
 * cannot reach is that file's own result rather than the whole request's. It
 * is reported as its own reason, not folded into "failed to check in", so the
 * caller can tell "this is not yours" from "this is locked by someone else".
 *
 * Returns null for anything else, which the existing catch handles.
 */
function batchDenial(
  error: unknown,
): { error: string; details?: string } | null {
  if (error instanceof NotFoundError) return { error: 'File not found' }
  if (error instanceof PermissionDeniedError) return { error: 'Access denied' }
  if (
    error instanceof ValidationError &&
    error.message === 'File has been deleted'
  ) {
    return { error: 'File has been deleted' }
  }
  return null
}

/**
 * The deployment's default derivative formats, read once at boot so a
 * malformed `CAD_DEFAULT_OUTPUT_FORMATS` stops the server with an error naming
 * the variable rather than surfacing on the first conversion request.
 *
 * Deliberately not the body schema's `.default()`: that would publish this
 * machine's environment as the v1 contract, and `openapi:snapshot` would
 * record whatever the regenerating machine had set.
 */
const CONFIGURED_CAD_OUTPUT_FORMATS = configuredCadOutputFormats()

const convertInputSchema = z.object({
  meshQuality: z.enum(['preview', 'standard', 'high']).default('standard'),
  outputFormats: cadOutputFormatsSchema
    .optional()
    .describe(
      'Derivative formats to store: `glb` (the web viewer format) and/or ' +
        '`stl` (3D printing, CAM, import into other tools). Omitted, the ' +
        'server uses its configured default, `CAD_DEFAULT_OUTPUT_FORMATS` — ' +
        'both unless the deployment changes it. STL is stored regardless ' +
        'when `decompose` is true, and as a fallback when none of the ' +
        'requested formats could be produced (an IGES source has no GLB).',
    ),
  decompose: z
    .boolean()
    .default(false)
    .describe(
      'Split a multi-solid assembly into one mesh per solid instead of one ' +
        'mesh for the whole file.',
    ),
  targetItemId: z
    .string()
    .uuid()
    .optional()
    .describe(
      'Attach the converted mesh to this item instead of the source ' +
        'file’s own — e.g. a STEP held on a Document producing an STL on ' +
        'the Part.',
    ),
})

const setFileCategorySchema = z.object({
  /** `null` clears a manual override and falls back to auto-detection. */
  category: z.enum(FILE_CATEGORY_VALUES).nullable(),
})

const setFileApplicabilitySchema = z.object({
  /** `null` makes the file common to every execution. */
  applicability: optionApplicabilitySchema.nullable(),
})

const watermarkRequestSchema = z.object({
  text: z.string().min(1).max(120),
  subtext: z.string().max(200).nullable().optional(),
  position: z.enum(WATERMARK_POSITIONS).default('diagonal'),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default('#dc2626'),
  opacity: z.number().min(0.05).max(1).default(0.25),
  reason: z.string().max(200).optional(),
})

interface BatchFileCheckinResult {
  checkedIn: Array<{
    fileId: string
    fileName: string
  }>
  errors: Array<{
    fileId: string
    error: string
    details?: string
  }>
}

interface BatchFileCheckoutResult {
  checkedOut: Array<{
    fileId: string
    fileName: string
    checkedOutAt: Date
  }>
  errors: Array<{
    fileId: string
    error: string
    details?: string
  }>
}

const app = new Hono()

// File actions belonging to optional packages — PDF signing, for one. Mounted
// first so a contributed static path cannot be swallowed by a parameterized
// route below. Nothing is registered on a core-only build.
mountRoutes(app, 'files')

// =============================================
// Static routes MUST come before parameterized
// =============================================

// POST /api/files/batch-checkin
app.post(
  '/batch-checkin',
  adapt(
    apiHandler(
      {
        body: batchFileCheckinRequestSchema,
      },
      async ({ body: { fileIds }, request, user }) => {
        const checkedIn: Array<{ fileId: string; fileName: string }> = []
        const errors: Array<{
          fileId: string
          error: string
          details?: string
        }> = []

        // Process each file
        for (const fileId of fileIds) {
          try {
            // Reach first. A batch is a list of ids from the caller, so
            // without this it was the widest way into the vault: one request
            // could unlock a hundred files across every program.
            // Releasing one's own file lock must remain possible if the item
            // became protected after checkout, so this checks owner RBAC but
            // deliberately does not require current content editability.
            const { file } = await requireFileMutation(
              request,
              fileId,
              user.id,
              { requireEditable: false },
            )

            // Checkin the file (unlock without new version)
            await FileService.checkInFile(fileId, user.id)

            checkedIn.push({
              fileId,
              fileName: file.originalFileName,
            })
          } catch (error) {
            // `requirePermission` throws a Response so apiHandler can retain
            // the standard auth envelope. Do not fold that into a batch row.
            if (error instanceof Response) throw error
            const denial = batchDenial(error)
            if (denial) {
              errors.push({ fileId, ...denial })
              continue
            }

            const errorMessage = (error as Error).message

            errors.push({
              fileId,
              error: 'Failed to checkin file',
              details: errorMessage,
            })
          }
        }

        const result: BatchFileCheckinResult = {
          checkedIn,
          errors,
        }

        // Return 207 Multi-Status if there are both successes and errors
        // Return 200 OK if all succeeded
        // Return 400 Bad Request if all failed
        let status = 200
        if (errors.length > 0 && checkedIn.length > 0) {
          status = 207 // Multi-Status
        } else if (errors.length > 0 && checkedIn.length === 0) {
          status = 400
        }

        return jsonResponse(result, status)
      },
    ),
  ),
)

// POST /api/files/batch-checkout
app.post(
  '/batch-checkout',
  adapt(
    apiHandler(
      {
        body: batchFileCheckoutRequestSchema,
      },
      async ({ body: { fileIds }, request, user }) => {
        const checkedOut: Array<{
          fileId: string
          fileName: string
          checkedOutAt: Date
        }> = []
        const errors: Array<{
          fileId: string
          error: string
          details?: string
        }> = []

        // Process each file
        for (const fileId of fileIds) {
          try {
            const { file } = await requireFileMutation(request, fileId, user.id)

            // Checkout the file
            await FileService.checkOutFile(fileId, user.id)

            checkedOut.push({
              fileId,
              fileName: file.originalFileName,
              checkedOutAt: new Date(),
            })
          } catch (error) {
            if (error instanceof Response) throw error
            const denial = batchDenial(error)
            if (denial) {
              errors.push({ fileId, ...denial })
              continue
            }

            const errorMessage = (error as Error).message

            // Parse the error message for better details
            let details: string | undefined
            if (errorMessage.includes('already checked out')) {
              // Extract user info from error message if available
              details = errorMessage
            }

            errors.push({
              fileId,
              error: 'Failed to checkout file',
              details: details || errorMessage,
            })
          }
        }

        const result: BatchFileCheckoutResult = {
          checkedOut,
          errors,
        }

        // Return 207 Multi-Status if there are both successes and errors
        // Return 201 Created if all succeeded
        // Return 400 Bad Request if all failed
        let status = 201
        if (errors.length > 0 && checkedOut.length > 0) {
          status = 207 // Multi-Status
        } else if (errors.length > 0 && checkedOut.length === 0) {
          status = 400
        }

        return jsonResponse(result, status)
      },
    ),
  ),
)

// =============================================
// Parameterized routes with :fileId
// =============================================

// GET /api/files
app.get(
  '/',
  adapt(
    apiHandler(
      { permission: ['documents', 'read'] },
      async ({ request, user }) => {
        // Validated, not parseInt: `limit=abc` used to become NaN and reach the
        // query. The 100 default predates the freeze and is kept — the OpenAPI
        // snapshot is the authority on per-endpoint defaults.
        const { limit } = parseQuery(
          request,
          z.object({
            limit: z.coerce.number().int().min(1).max(500).default(100),
          }),
        )

        // `documents:read` says the caller may read files; it does not say
        // whose. Bound the listing to the designs the caller can reach, the
        // same set `requireFileAccess` enforces on every by-id file route.
        const accessScope = await AccessControlService.getAccessScope(user.id)

        const files = await FileService.listAllFiles({
          limit,
          latestOnly: true,
          includeDeleted: false,
          accessScope,
        })

        return {
          files,
          count: files.length,
        }
      },
    ),
  ),
)

// DELETE /api/files/:fileId
app.delete(
  '/:fileId',
  adapt(
    apiHandler<{ fileId: string }>({}, async ({ params, request, user }) => {
      const { fileId } = params

      const judged = await requireFileMutation(request, fileId, user.id)
      await FileService.deleteFile(fileId, user.id, judged)

      return {
        success: true,
        message: 'File deleted successfully',
      }
    }),
  ),
)

// PATCH /api/files/:fileId/category
app.patch(
  '/:fileId/category',
  adapt(
    apiHandler<{ fileId: string }, z.infer<typeof setFileCategorySchema>>(
      {
        body: setFileCategorySchema,
        access: ({ request, params, user }) =>
          requireFileMutation(request, params.fileId, user.id),
        openapi: {
          summary: "Set or clear a file's category",
          description:
            'Categories are guessed from the filename at upload. Send a category ' +
            "to record a person's answer instead — it is marked manual and nothing " +
            're-detects over it, including a new version uploaded on check-in. Send ' +
            'null to clear the override and fall back to auto-detection.',
          request: {
            params: z.object({ fileId: z.string().uuid() }),
          },
          responses: {
            200: {
              schema: z.object({
                file: z.object({
                  id: z.string().uuid(),
                  fileCategory: z.string().nullable(),
                  categorySource: z.enum(CATEGORY_SOURCES),
                  isPrimaryModel: z.boolean(),
                }),
              }),
            },
          },
        },
      },
      async ({ body, params, request, user }) => {
        const { fileId } = params

        const file = await FileService.setFileCategory(
          fileId,
          body.category,
          user.id,
          await requireFileMutation(request, fileId, user.id),
        )

        return { file }
      },
    ),
  ),
)

// PATCH /api/files/:fileId/applicability
app.patch(
  '/:fileId/applicability',
  adapt(
    apiHandler<{ fileId: string }, z.infer<typeof setFileApplicabilitySchema>>(
      {
        body: setFileApplicabilitySchema,
        access: ({ params, request, user }) =>
          requireFileMutation(request, params.fileId, user.id),
        openapi: {
          summary: "Set a file's product-configuration applicability",
          description:
            'The file remains owned and revisioned by its Part. Null makes it ' +
            'common to every execution; otherwise it is effective when any ' +
            'condition matches the Part selections.',
          request: {
            params: z.object({ fileId: z.string().uuid() }),
          },
        },
      },
      async ({ body, params, request, user }) => {
        const file = await FileService.setFileApplicability(
          params.fileId,
          body.applicability,
          user.id,
          await requireFileMutation(request, params.fileId, user.id),
        )
        return { file }
      },
    ),
  ),
)

/** The multipart contract of a check-in that stores a new version. */
const fileCheckinFormSchema = z.object({
  file: z.file().optional().describe('The new version. Omit only to unlock.'),
  description: z.string().optional(),
  derivativeSourceFileId: z
    .string()
    .uuid()
    .optional()
    .describe(
      'The file this version was derived from, recorded with its version: the ' +
        'native file a STEP was exported from, say. Any version of a file of ' +
        'the same item, on main or on the same branch. Omitted, the file keeps ' +
        'the source it had, with the source version unknown.',
    ),
})

// POST /api/files/:fileId/checkin
app.post(
  '/:fileId/checkin',
  adapt(
    apiHandler<{ fileId: string }>(
      {
        rateLimit: 'upload',
        openapi: {
          summary: 'Check in a file, with or without a new version',
          description:
            'With no body, releases your checkout. As `multipart/form-data` ' +
            'with a `file` part, stores it as the next version and releases ' +
            'the checkout.',
          request: {
            params: z.object({ fileId: z.string().uuid() }),
            // documented-not-enforced: multipart, not JSON, and optional.
            body: {
              schema: fileCheckinFormSchema,
              mediaType: 'multipart/form-data',
              required: false,
            },
          },
        },
      },
      async ({ request, params, user }) => {
        const { fileId } = params

        // Check if multipart (new version) or just unlock
        const contentType = request.headers.get('content-type') || ''
        const replacesContent = contentType.includes('multipart/form-data')

        // Before the multipart read: an unreachable or read-only file is a
        // refusal, not an upload the caller has already spent bandwidth on.
        // A plain check-in only releases the caller's lock, so it remains
        // possible if the item became protected after checkout.
        const judged = await requireFileMutation(request, fileId, user.id, {
          requireEditable: replacesContent,
        })

        if (replacesContent) {
          // New version upload
          const formData = await request.formData()
          const file = formData.get('file') as File | null

          if (file) {
            const arrayBuffer = await file.arrayBuffer()
            const buffer = Buffer.from(arrayBuffer)

            const metadata = {
              originalFileName: file.name,
              mimeType: file.type || 'application/octet-stream',
              size: file.size,
              description: formData.get('description')?.toString(),
            }
            const derivativeSourceFileId = z
              .string()
              .uuid()
              .optional()
              .parse(
                formData.get('derivativeSourceFileId')?.toString() || undefined,
              )

            const newVersion = await FileService.checkInFile(
              fileId,
              user.id,
              buffer,
              metadata,
              derivativeSourceFileId,
              judged,
            )

            return {
              success: true,
              message: 'File checked in with new version',
              newVersion,
            }
          }
        }

        // Just unlock without new version
        await FileService.checkInFile(fileId, user.id)

        return {
          success: true,
          message: 'File checked in successfully',
        }
      },
    ),
  ),
)

// POST /api/files/:fileId/checkout
app.post(
  '/:fileId/checkout',
  adapt(
    apiHandler<{ fileId: string }>({}, async ({ params, request, user }) => {
      const { fileId } = params

      await requireFileMutation(request, fileId, user.id)
      await FileService.checkOutFile(fileId, user.id)

      return {
        success: true,
        message: 'File checked out successfully',
      }
    }),
  ),
)

// POST /api/files/:fileId/convert
app.post(
  '/:fileId/convert',
  adapt(
    apiHandler<
      { fileId: string },
      z.infer<typeof convertInputSchema> | undefined
    >(
      {
        body: convertInputSchema.optional(),
        access: ({ request, params, user }) =>
          requireFileMutation(request, params.fileId, user.id, {
            action: 'read',
            requireEditable: false,
          }),
        openapi: {
          summary: 'Queue a CAD file for mesh conversion',
          description:
            'STEP (.step/.stp) and IGES (.iges/.igs) only. Returns 202 with ' +
            'the id of a background job — poll GET /api/v1/jobs/:id for its ' +
            'result; the requested meshes (GLB and/or STL) appear as new ' +
            'files on the target item when it completes. The body is ' +
            'optional: an absent or unparseable one runs on the defaults ' +
            'below.',
          request: {
            params: z.object({ fileId: z.string().uuid() }),
            // The schema comes from `body:` above; this says the body may be
            // omitted altogether, which the option alone cannot express.
            body: { schema: convertInputSchema, required: false },
          },
          responses: {
            202: {
              schema: z.object({ jobId: z.string().uuid() }),
              description: 'Conversion queued',
            },
          },
        },
      },
      async ({ body, params, request, user }) => {
        const { fileId } = params

        // 503 when the deployment runs no converter (CAD_CONVERTER=off):
        // nothing would ever consume the job.
        assertCadConversionEnabled()

        // Conversion reads the source but writes a new attachment to its
        // target. The source only needs read authority; the output owner must
        // be editable and supplies the dynamic update permission.
        const file = await requireFileAccess(fileId, user.id)

        // Validate file extension is a supported CAD format
        const ext = file.fileName
          .substring(file.fileName.lastIndexOf('.'))
          .toLowerCase()
        if (!CAD_EXTENSIONS.has(ext)) {
          throw new ValidationError(
            `Unsupported file format: ${ext}. Supported formats: STEP (.step/.stp), IGES (.iges/.igs)`,
          )
        }

        // An absent body runs on the schema's own defaults. A body that is
        // present but wrong is now a 400: it used to be swallowed by the same
        // catch that handled "no body at all", so a caller asking for
        // meshQuality: 'ultra' silently got 'standard'.
        const input = body ?? convertInputSchema.parse({})

        // Submit conversion job
        // targetItemId allows directing output to a different item (e.g., STEP on Document -> STL on Part)
        const outputItemId = input.targetItemId ?? file.itemId
        const { branch: outputBranch } = await requireItemFileMutation(
          request,
          outputItemId,
          user.id,
        )
        const job = await JobService.submit(
          'conversion.cad.step-to-stl',
          {
            vaultFileId: fileId,
            itemId: outputItemId,
            outputBranchId: outputBranch?.branchId ?? null,
            // Always explicit: the job records the formats it was asked
            // for, so a later change to the deployment default does not
            // reinterpret rows already queued.
            outputFormats: cadJobOutputFormats(
              input.outputFormats ?? CONFIGURED_CAD_OUTPUT_FORMATS,
              input.decompose,
            ),
            meshQuality: input.meshQuality,
            decompose: input.decompose,
            userId: user.id,
          },
          user.id,
          { itemId: outputItemId },
        )

        return new Response(JSON.stringify({ data: { jobId: job.id } }), {
          status: 202,
          headers: { 'Content-Type': 'application/json' },
        })
      },
    ),
  ),
)

// GET /api/files/:fileId/download
app.get(
  '/:fileId/download',
  adapt(
    apiHandler<{ fileId: string }>(
      { permission: ['documents', 'read'] },
      async ({ params, user }) => {
        const { fileId } = params

        const file = await requireFileAccess(fileId, user.id)

        // Use streaming for files larger than 10MB
        if (file.fileSize > 10 * 1024 * 1024) {
          const stream = await FileService.createFileStream(fileId, user.id)

          return new Response(stream, {
            headers: {
              'Content-Type': file.mimeType,
              'Content-Disposition': `attachment; filename="${encodeURIComponent(file.originalFileName)}"`,
              'Content-Length': file.fileSize.toString(),
              'X-Content-Type-Options': 'nosniff',
            },
          })
        } else {
          // Download entire file for smaller files
          const data = await FileService.downloadFile(fileId, user.id)

          // Convert Buffer to Uint8Array for Response constructor
          return new Response(new Uint8Array(data), {
            headers: {
              'Content-Type': file.mimeType,
              'Content-Disposition': `attachment; filename="${encodeURIComponent(file.originalFileName)}"`,
              'Content-Length': data.length.toString(),
              'X-Content-Type-Options': 'nosniff',
            },
          })
        }
      },
    ),
  ),
)

// GET /api/files/:fileId/content
//
// The same bytes as /download, served for rendering rather than for saving:
// inline disposition, a Content-Type taken from the extension allowlist rather
// than from the caller-supplied mimeType, and a `view` rather than a
// `download` entry in the file's history.
app.get(
  '/:fileId/content',
  adapt(
    apiHandler<{ fileId: string }>(
      {
        permission: ['documents', 'read'],
        openapi: {
          summary: 'Stream a file inline for in-app preview',
          description:
            'Serves the file for rendering in the embedded viewer. Only formats Cascadia can display are served (PDF, raster images, SVG, plain text) and only up to the preview size ceiling for that format; anything else must be downloaded. Logs a `view` action rather than a `download`.',
          request: { params: z.object({ fileId: z.string().uuid() }) },
          responses: {
            200: {
              raw: true,
              mediaType: 'application/octet-stream',
              description:
                'File content, inline. 415 if the format is not previewable, 413 if it exceeds the preview size ceiling.',
            },
          },
        },
      },
      async ({ params, user }) => {
        const { fileId } = params
        const file = await requireFileAccess(fileId, user.id)

        // Trust the extension, not the stored mimeType: the latter is whatever
        // the uploading client asserted, and these bytes are served inline
        // from the app's own origin.
        const format = previewFormatFor(file.originalFileName)
        if (!format) {
          throw new FileTypeNotAllowedError(
            file.originalFileName,
            PREVIEWABLE_EXTENSIONS,
          )
        }

        // No Range support in the storage layer yet, so the viewer pulls the
        // file whole. Past this point downloading is the cheaper path. A few
        // formats cap lower than the global ceiling because their viewer, not
        // the transfer, is what gives out first.
        const maxBytes = maxPreviewBytesFor(format)
        if (file.fileSize > maxBytes) {
          throw new FileTooLargeError(maxBytes, file.fileSize)
        }

        const headers = {
          'Content-Type': format.contentType,
          'Content-Disposition': `inline; filename="${encodeURIComponent(file.originalFileName)}"`,
          'Content-Length': file.fileSize.toString(),
          'X-Content-Type-Options': 'nosniff',
          // Belt and braces if these bytes are ever loaded as a document
          // rather than fetched by the viewer.
          'Content-Security-Policy': "sandbox; default-src 'none'",
        }

        // Use streaming for files larger than 10MB
        if (file.fileSize > 10 * 1024 * 1024) {
          const stream = await FileService.createFileStream(
            fileId,
            user.id,
            'view',
          )
          return new Response(stream, { headers })
        }

        const data = await FileService.downloadFile(fileId, user.id, 'view')
        return new Response(new Uint8Array(data), {
          headers: { ...headers, 'Content-Length': data.length.toString() },
        })
      },
    ),
  ),
)

// ============================================
// Markup
// ============================================

// GET /api/files/:fileId/annotations
app.get(
  '/:fileId/annotations',
  adapt(
    apiHandler<{ fileId: string }>(
      {
        permission: ['documents', 'read'],
        openapi: {
          summary: "List a file's markup",
          request: { params: z.object({ fileId: z.string().uuid() }) },
        },
      },
      async ({ params, user }) => {
        await requireFileAccess(params.fileId, user.id)
        return { annotations: await AnnotationService.list(params.fileId) }
      },
    ),
  ),
)

// POST /api/files/:fileId/annotations
//
// Writing markup needs the owning item's checkout, not just `documents:update`
// — see AnnotationService for why marking up a drawing is an edit to the
// engineering record rather than a personal note.
app.post(
  '/:fileId/annotations',
  adapt(
    apiHandler<{ fileId: string }, z.infer<typeof createAnnotationSchema>>(
      {
        body: createAnnotationSchema,
        access: ({ request, params, user }) =>
          requireFileMutation(request, params.fileId, user.id, {
            requireEditable: false,
          }),
        openapi: {
          summary: 'Add markup to a file',
          description:
            'Requires the owning item to be checked out to the caller. Responds 409 when it is not, or is checked out by somebody else.',
          request: {
            params: z.object({ fileId: z.string().uuid() }),
          },
        },
      },
      async ({ body: input, params, user }) => {
        // AnnotationService gates on the owning item's checkout, not on who
        // may reach the design it belongs to.
        const annotation = await AnnotationService.create(
          params.fileId,
          input,
          user.id,
        )
        return jsonResponse({ annotation }, 201)
      },
    ),
  ),
)

// PATCH /api/files/:fileId/annotations/:annotationId
app.patch(
  '/:fileId/annotations/:annotationId',
  adapt(
    apiHandler<
      { fileId: string; annotationId: string },
      z.infer<typeof updateAnnotationSchema>
    >(
      {
        body: updateAnnotationSchema,
        access: ({ request, params, user }) =>
          requireFileMutation(request, params.fileId, user.id, {
            requireEditable: false,
          }),
        openapi: {
          summary: 'Revise markup (author only)',
          request: {
            params: z.object({
              fileId: z.string().uuid(),
              annotationId: z.string().uuid(),
            }),
          },
        },
      },
      async ({ body: input, params, user }) => {
        return {
          annotation: await AnnotationService.update(
            params.fileId,
            params.annotationId,
            input,
            user.id,
          ),
        }
      },
    ),
  ),
)

// DELETE /api/files/:fileId/annotations/:annotationId
app.delete(
  '/:fileId/annotations/:annotationId',
  adapt(
    apiHandler<{ fileId: string; annotationId: string }>(
      {
        access: ({ request, params, user }) =>
          requireFileMutation(request, params.fileId, user.id, {
            requireEditable: false,
          }),
        openapi: {
          summary: 'Remove markup',
          request: {
            params: z.object({
              fileId: z.string().uuid(),
              annotationId: z.string().uuid(),
            }),
          },
        },
      },
      async ({ params, user }) => {
        await AnnotationService.delete(
          params.fileId,
          params.annotationId,
          user.id,
        )
        return { deleted: true }
      },
    ),
  ),
)

// ============================================
// Assembly model parts
// ============================================

// GET /api/files/:fileId/cad-nodes
//
// What the 3D viewer needs to make an assembly selectable: the model's own
// parts, each resolved to the PLM part it is. Empty for a flat model, which
// is every single part and every assembly converted before the CAD converter
// started writing a glTF node per part.
app.get(
  '/:fileId/cad-nodes',
  adapt(
    apiHandler<{ fileId: string }>(
      {
        permission: ['documents', 'read'],
        openapi: {
          summary: "List an assembly model's selectable parts",
          description:
            'Each glTF node in the model, resolved to a PLM part by matching ' +
            "the CAD's own name against the assembly's BOM, with any recorded " +
            'corrections applied. Empty for a model with no part structure.',
          request: {
            params: z.object({ fileId: z.string().uuid() }),
            query: z.object({
              branchId: z
                .string()
                .uuid()
                .optional()
                .describe('Resolve the BOM as this branch sees it.'),
            }),
          },
        },
      },
      async ({ params, request, user }) => {
        await requireFileAccess(params.fileId, user.id)
        // Validated against the same schema the annotation above documents, so
        // `branchId=nonsense` is a 400 and not a Postgres uuid-syntax 500.
        const { branchId } = parseQuery(
          request,
          z.object({ branchId: z.string().uuid().optional() }),
        )
        return CadModelNodeService.listNodes(params.fileId, { branchId })
      },
    ),
  ),
)

// PUT /api/files/:fileId/cad-nodes/link
//
// Correct what a node in the model is. `parts:update` rather than
// `documents:update`: the statement being recorded is about part structure —
// "this geometry is that part" — not about the file carrying it.
app.put(
  '/:fileId/cad-nodes/link',
  adapt(
    apiHandler<{ fileId: string }, z.infer<typeof setNodeLinkSchema>>(
      {
        body: setNodeLinkSchema,
        permission: ['parts', 'update'],
        openapi: {
          summary: 'Bind a model part to a PLM part',
          description:
            'A null `partItemId` records that the node is deliberately not a ' +
            'BOM part, which suppresses the automatic match. To hand the node ' +
            'back to matching, reset it instead.',
          request: {
            params: z.object({ fileId: z.string().uuid() }),
          },
        },
      },
      async ({ body: input, params, user }) => {
        await requireFileAccess(params.fileId, user.id)
        if (input.partItemId) {
          await requireItemAccess(user.id, input.partItemId)
        }
        return {
          node: await CadModelNodeService.setLink(
            params.fileId,
            input.nodeKey,
            input.partItemId,
            user.id,
          ),
        }
      },
    ),
  ),
)

// POST /api/files/:fileId/cad-nodes/reset
app.post(
  '/:fileId/cad-nodes/reset',
  adapt(
    apiHandler<{ fileId: string }, z.infer<typeof resetNodeLinkSchema>>(
      {
        body: resetNodeLinkSchema,
        permission: ['parts', 'update'],
        openapi: {
          summary: "Drop a node's recorded part, restoring the automatic match",
          request: {
            params: z.object({ fileId: z.string().uuid() }),
          },
        },
      },
      async ({ body: input, params, user }) => {
        await requireFileAccess(params.fileId, user.id)
        return {
          node: await CadModelNodeService.clearLink(
            params.fileId,
            input.nodeKey,
          ),
        }
      },
    ),
  ),
)

// ============================================
// CAD structure snapshots
// ============================================

const fileStructureQuerySchema = z.object({
  resolve: z
    .enum(['true', 'false'])
    .optional()
    .describe(
      'When `true`, also resolve each reference to its exact item and ' +
        'file version. The stored snapshot is unchanged.',
    ),
})

const fileStructureResponseSchema = z.object({
  fileId: z.string().uuid(),
  snapshot: cadFileStructureSchema.nullable(),
  resolvedReferences: z
    .array(resolvedCadFileStructureReferenceSchema)
    .optional()
    .describe('Present when `resolve=true`; empty when there is no snapshot.'),
})

const fileStructurePutResponseSchema = z.object({
  fileId: z.string().uuid(),
  snapshot: cadFileStructureSchema,
})

// GET /api/files/:fileId/structure
//
// The CAD structure snapshot bound to this exact file version, or null when
// the connector has not sent one (normal for legacy files and for every
// checked-in version until the connector PUTs its snapshot). Branch
// visibility follows the file row: the row itself is the version the caller
// is looking at. `?resolve=true` adds exact item/version resolution of the
// references for conversion jobs; nothing resolved is stored.
app.get(
  '/:fileId/structure',
  adapt(
    apiHandler<
      { fileId: string },
      unknown,
      z.infer<typeof fileStructureQuerySchema>
    >(
      {
        permission: ['documents', 'read'],
        query: fileStructureQuerySchema,
        access: ({ params, user }) => requireFileAccess(params.fileId, user.id),
        openapi: {
          summary: "Read a file version's CAD structure snapshot",
          description:
            'One snapshot describes one file version: its own BOM rows and ' +
            'direct references, with no nested snapshots. Returns ' +
            '`snapshot: null` when the connector has not sent one yet. ' +
            '`resolve=true` resolves references to exact item and file ' +
            'versions (ambiguous path-only references stay unresolved). ' +
            'A path-only reference matches the file on the item version ' +
            "current in this file's context; a reference to a file the " +
            'caller may not read is reported as `file-not-found`.',
          request: { params: z.object({ fileId: z.string().uuid() }) },
          responses: { 200: { schema: fileStructureResponseSchema } },
        },
      },
      async ({ params, query, user }) => {
        const snapshot = await FileStructureService.getStructure(params.fileId)
        if (query.resolve === 'true') {
          // Resolved as this reader sees it: a reference to an item they may
          // not read comes back unresolved, without its identity.
          const resolvedReferences = snapshot
            ? await FileStructureService.resolveReferences(
                params.fileId,
                snapshot,
                user.id,
              )
            : []
          return { fileId: params.fileId, snapshot, resolvedReferences }
        }
        return { fileId: params.fileId, snapshot }
      },
    ),
  ),
)

// PUT /api/files/:fileId/structure
//
// Replace the snapshot for the current version of a native CAD file. Follows
// the same editability rules as checking in new content: released files and
// locked branches refuse it, branch working copies need the branch checkout,
// and a superseded version is a 409 (its snapshot belongs to history). The
// connector sends this after an upload/check-in returned the new file id.
app.put(
  '/:fileId/structure',
  adapt(
    apiHandler<{ fileId: string }, z.infer<typeof cadFileStructureSchema>>(
      {
        body: cadFileStructureSchema,
        // A snapshot can be megabytes, like the uploads check-in limits.
        rateLimit: 'upload',
        // Same gate as content mutations (check-in/upload): owning item RBAC,
        // design editability/release lock, branch context. Declared as `access`
        // so it runs before the body is read.
        access: ({ request, params, user }) =>
          requireFileMutation(request, params.fileId, user.id, {
            requireEditable: true,
          }),
        openapi: {
          summary: "Replace a file version's CAD structure snapshot",
          description:
            'Atomic replace (one row per native-file version). Follows ' +
            'check-in rules: a released file, locked branch, another user’s ' +
            'checkout or a superseded version refuses the write. Reference ' +
            '`fileId`s must name a known, undeleted file version the caller ' +
            'may read, visible on main, branchless, or on the same branch ' +
            'as this file; any version and any item are allowed.',
          request: { params: z.object({ fileId: z.string().uuid() }) },
          responses: { 200: { schema: fileStructurePutResponseSchema } },
        },
      },
      async ({ body, params, request, user }) => {
        const snapshot = await FileStructureService.putStructure({
          fileId: params.fileId,
          snapshot: body,
          userId: user.id,
          judged: await requireFileMutation(request, params.fileId, user.id),
        })
        return { fileId: params.fileId, snapshot }
      },
    ),
  ),
)

// ============================================
// Watermarking and signing
// ============================================

// POST /api/files/:fileId/watermark
//
// Dispatches the same job the ECO release hook uses, so a manual stamp
// ("UNCONTROLLED COPY", "FOR REVIEW ONLY") and an automatic one leave
// identical traces in the file history.
app.post(
  '/:fileId/watermark',
  adapt(
    apiHandler<{ fileId: string }, z.infer<typeof watermarkRequestSchema>>(
      {
        body: watermarkRequestSchema,
        access: ({ request, params, user }) =>
          requireFileMutation(request, params.fileId, user.id),
        openapi: {
          summary: 'Queue a watermark stamp for a PDF attachment',
          request: {
            params: z.object({ fileId: z.string().uuid() }),
          },
        },
      },
      async ({ body: input, params, user }) => {
        // The manual endpoint is a user mutation and is gated here. Release
        // hooks call the job/FileService directly and remain able to stamp
        // superseded revisions as a deliberate system transformation.
        const file = await requireFileAccess(params.fileId, user.id)

        if (previewFormatFor(file.originalFileName)?.kind !== 'pdf') {
          throw new ValidationError('Only PDF attachments can be watermarked')
        }

        const job = await JobService.submit(
          'document.watermark.apply',
          {
            ...input,
            fileIds: [params.fileId],
            userId: user.id,
            requireEditable: true,
          },
          user.id,
          { itemId: file.itemId },
        )

        return jsonResponse({ jobId: job.id, status: job.status }, 202)
      },
    ),
  ),
)

// POST /api/files/:fileId/force-unlock
app.post(
  '/:fileId/force-unlock',
  adapt(
    apiHandler<{ fileId: string }>(
      {
        // Charged in two parts, like POST /items/:id/unlock. The owning
        // item's dynamic update tuple is checked below; the instance-admin
        // override is charged only when this call actually evicts someone.
        openapi: {
          summary: 'Release a file checkout lock held by another user',
          description:
            "Requires update permission for the file's owning item type, plus system:manage when the lock belongs to someone else. Releasing a lock you hold yourself is an ordinary check-in and needs no override.",
          request: {
            params: z.object({ fileId: z.string().uuid() }),
          },
        },
      },
      async ({ params, request, user }) => {
        const { fileId } = params

        // Unlocking changes no engineering content, so it requires the
        // owner's update authority but remains possible on a protected item.
        const { file } = await requireFileMutation(request, fileId, user.id, {
          requireEditable: false,
        })

        if (!file.isCheckedOut) {
          return { success: true, message: 'File is not checked out' }
        }

        if (file.checkedOutBy !== user.id) {
          // Breaking another user's lock discards whatever they had in
          // progress, which is the same instance-admin override that
          // POST /items/:id/unlock charges to evict an item's holder. The
          // ordinary release is POST /:fileId/checkin, holder-only in
          // FileService.checkInFile; this route exists to override that.
          //
          // Deliberately below the "not checked out" early return, so a
          // caller that merely loses a race to another release keeps its 200
          // instead of being turned into a 403.
          await requirePermission(request, 'system', 'manage')
        }

        await FileService.forceReleaseLock(
          fileId,
          user.id,
          'admin-force-unlock',
        )

        return { success: true, message: 'File lock released by admin' }
      },
    ),
  ),
)

// GET /api/files/:fileId/lock-status
app.get(
  '/:fileId/lock-status',
  adapt(
    apiHandler<{ fileId: string }>(
      { permission: ['documents', 'read'] },
      async ({ params, user }) => {
        const { fileId } = params

        try {
          await requireFileAccess(fileId, user.id)

          const status = await FileService.getFileLockStatus(fileId)
          return status
        } catch (error) {
          if (error instanceof Error && error.message === 'File not found') {
            throw new NotFoundError('File', fileId)
          }
          throw error
        }
      },
    ),
  ),
)

// GET /api/files/:fileId/metadata
app.get(
  '/:fileId/metadata',
  adapt(
    apiHandler<{ fileId: string }>(
      { permission: ['documents', 'read'] },
      async ({ params, user }) => {
        const { fileId } = params

        const file = await requireFileAccess(fileId, user.id)

        return { file }
      },
    ),
  ),
)

// GET /api/files/:fileId/thumbnail
app.get(
  '/:fileId/thumbnail',
  adapt(
    apiHandler<{ fileId: string }>(
      { permission: ['documents', 'read'] },
      async ({ params, user }) => {
        const { fileId } = params

        // The parent is the boundary: a thumbnail belongs to the same item,
        // so reaching one is reaching the other.
        const file = await requireFileAccess(fileId, user.id)

        if (!file.thumbnailFileId) {
          return new Response(null, { status: 404 })
        }

        const thumbnailFile = await FileService.getFileMetadata(
          file.thumbnailFileId,
        )
        if (!thumbnailFile) {
          return new Response(null, { status: 404 })
        }

        const data = await FileService.downloadFile(
          file.thumbnailFileId,
          user.id,
        )

        return new Response(new Uint8Array(data), {
          headers: {
            'Content-Type': 'image/png',
            'Content-Length': data.length.toString(),
            'Cache-Control': 'public, max-age=86400',
            'X-Content-Type-Options': 'nosniff',
          },
        })
      },
    ),
  ),
)

// GET /api/files/:fileId/versions
app.get(
  '/:fileId/versions',
  adapt(
    apiHandler<{ fileId: string }>(
      { permission: ['documents', 'read'] },
      async ({ params, user }) => {
        const { fileId } = params

        await requireFileAccess(fileId, user.id)

        try {
          const versions = await FileService.listFileVersions(fileId)

          return {
            versions,
            totalVersions: versions.length,
          }
        } catch (error) {
          if (error instanceof Error && error.message === 'File not found') {
            throw new NotFoundError('File', fileId)
          }
          throw error
        }
      },
    ),
  ),
)

// GET /api/files/:fileId/versions/:version/download
app.get(
  '/:fileId/versions/:version/download',
  adapt(
    apiHandler<{ fileId: string; version: string }>(
      { permission: ['documents', 'read'] },
      async ({ params, user }) => {
        const { fileId, version } = params

        await requireFileAccess(fileId, user.id)

        const versionNumber = parseInt(version, 10)
        if (isNaN(versionNumber) || versionNumber < 1) {
          throw new ValidationError('Invalid version number')
        }

        // Get file metadata for this version
        let file: Awaited<ReturnType<typeof FileService.getFileByVersion>>
        try {
          file = await FileService.getFileByVersion(fileId, versionNumber)
        } catch (error) {
          if (error instanceof Error && error.message === 'File not found') {
            throw new NotFoundError('File', fileId)
          }
          if (
            error instanceof Error &&
            error.message === 'File version not found'
          ) {
            throw new NotFoundError(
              'File version',
              `${fileId}@v${versionNumber}`,
            )
          }
          throw error
        }

        if (!file) {
          throw new NotFoundError('File version', `${fileId}@v${versionNumber}`)
        }

        // Use streaming for files larger than 10MB
        if (file.fileSize > 10 * 1024 * 1024) {
          const { stream } = await FileService.createFileVersionStream(
            fileId,
            versionNumber,
            user.id,
          )

          return new Response(stream, {
            headers: {
              'Content-Type': file.mimeType,
              'Content-Disposition': `attachment; filename="${encodeURIComponent(file.originalFileName)}"`,
              'Content-Length': file.fileSize.toString(),
              'X-Content-Type-Options': 'nosniff',
              'X-File-Version': versionNumber.toString(),
            },
          })
        } else {
          // Download entire file for smaller files
          const data = await FileService.downloadFileVersion(
            fileId,
            versionNumber,
            user.id,
          )

          return new Response(new Uint8Array(data), {
            headers: {
              'Content-Type': file.mimeType,
              'Content-Disposition': `attachment; filename="${encodeURIComponent(file.originalFileName)}"`,
              'Content-Length': data.length.toString(),
              'X-Content-Type-Options': 'nosniff',
              'X-File-Version': versionNumber.toString(),
            },
          })
        }
      },
    ),
  ),
)

export default app
