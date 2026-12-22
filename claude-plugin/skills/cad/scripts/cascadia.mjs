#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Search Cascadia and check CAD work into it, over the REST API.
 *
 *   node cascadia.mjs designs
 *   node cascadia.mjs search "M5x16 socket head"
 *   node cascadia.mjs get PN-000123 [--out DIR]
 *   node cascadia.mjs plan cascadia.json
 *   node cascadia.mjs apply cascadia.json --approve CODE
 *
 * Reads CASCADIA_URL and CASCADIA_API_KEY from the environment. Needs Node 22
 * or later and nothing else: it is copied to people's machines with the skill,
 * where this repository's packages are not installed.
 *
 * `plan` writes nothing. It prints what would change and a code derived from
 * exactly that. `apply` works the plan out again and refuses unless the code
 * still matches, so what is written is what the person was shown.
 *
 * `apply` can be run again after a failure. It saves each new item number into
 * the check-in file as soon as the parts exist, so a second run carries on from
 * there instead of creating the parts twice.
 */

import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

/** Fields a check-in file may set on a part, as the API names them. */
const ITEM_FIELDS = [
  'name',
  'description',
  'partType',
  'material',
  'weight',
  'weightUnit',
]
const PART_KEYS = new Set([
  ...ITEM_FIELDS,
  'itemNumber',
  'reuse',
  'step',
  'source',
  'bom',
])
const PART_TYPES = new Set(['Manufacture', 'Purchase', 'Phantom', 'Software'])

/** The import numbers its rows as a spreadsheet does: row 1 is the header. */
const FIRST_IMPORT_ROW = 2
const IMPORT_TIMEOUT_MS = 5 * 60_000
const CONVERT_TIMEOUT_MS = 12 * 60_000

/** A problem to tell the person about, as opposed to a bug in this script. */
class Stop extends Error {}

// ---------------------------------------------------------------- the API

function connection() {
  const url = process.env.CASCADIA_URL?.replace(/\/+$/, '')
  const key = process.env.CASCADIA_API_KEY
  if (!url || !key) {
    throw new Stop(
      'Set CASCADIA_URL (for example https://plm.example.com) and ' +
        'CASCADIA_API_KEY (a csc_... key from your Cascadia profile) in the ' +
        'environment, then start Claude Code again from that shell.',
    )
  }
  return { base: `${url.replace(/\/api\/v1$/, '')}/api/v1`, key }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function send(method, route, { query, json, form } = {}) {
  const { base, key } = connection()
  const url = new URL(base + route)
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(name, String(value))
  }
  const headers = { Authorization: `Bearer ${key}` }
  if (json) headers['Content-Type'] = 'application/json'

  for (let attempt = 1; ; attempt++) {
    let response
    try {
      response = await fetch(url, {
        method,
        headers,
        body: json ? JSON.stringify(json) : form,
      })
    } catch (error) {
      throw new Stop(
        `Could not reach ${url.origin}: ${error.cause?.message ?? error.message}`,
      )
    }
    // Refused before it did anything, so sending it again is safe.
    if (response.status === 429 && attempt < 6) {
      await sleep(1000 * Number(response.headers.get('retry-after') ?? 10))
      continue
    }
    if (response.ok) return response
    const body = await response.json().catch(() => null)
    const reason = body?.error?.message ?? response.statusText
    const details = body?.error?.details
    throw new Stop(
      `${method} ${route} answered ${response.status}: ${reason}` +
        (details ? `\n${JSON.stringify(details, null, 2)}` : ''),
    )
  }
}

async function api(method, route, options) {
  const response = await send(method, route, options)
  const body = await response.json()
  return body.data ?? body
}

async function waitForJob(jobId, what, timeout) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const job = await api('GET', `/jobs/${jobId}`)
    if (job.status === 'completed') return job.result
    if (['failed', 'cancelled', 'dead_letter'].includes(job.status)) {
      const reason = job.error?.message ?? job.error ?? job.status
      throw new Stop(`${what} failed: ${JSON.stringify(reason)}`)
    }
    await sleep(1000)
  }
  throw new Stop(
    `${what} has not finished: job ${jobId} is still waiting. Is the ` +
      'Cascadia jobs worker running? The job can still run later.',
  )
}

// --------------------------------------------------------------- searching

/**
 * The spellings to try for one search, for a Cascadia whose own search does not
 * yet match a size however it is written. It matches words by how they start,
 * and "M5×16mm" is stored as the words "M5" and "16mm" while "M5x16mm" is one
 * word. So a size is tried as typed and with its × or x turned into a space.
 */
function searchSpellings(text) {
  const spaced = text.replace(/(\d)\s*[x×*]\s*(?=\d)/gi, '$1 ')
  const joined = text.replace(/(\d)\s*[x×*]\s*(?=\d)/gi, '$1x')
  return [...new Set([text, joined, spaced])]
}

async function searchParts(text) {
  const found = new Map()
  for (const q of searchSpellings(text)) {
    const { items } = await api('GET', '/items/search', {
      query: { q, types: 'Part', designScope: 'all', limit: 25 },
    })
    for (const item of items) found.set(item.id, item)
  }
  return [...found.values()]
}

/**
 * The part with exactly this number. By column filter, not by search: a search
 * also finds longer numbers, and in an older Cascadia misses "AB.100/2".
 */
async function findByNumber(itemNumber) {
  const { items } = await api('GET', '/items', {
    query: {
      itemType: 'Part',
      columnFilters: JSON.stringify({ itemNumber }),
      limit: 500,
    },
  })
  const designs = await listDesigns()
  const matches = items
    .filter((item) => item.itemNumber === itemNumber)
    .map((item) => ({
      ...item,
      designCode: designs.find((d) => d.id === item.designId)?.code,
    }))
  if (matches.length > 1) {
    throw new Stop(
      `${itemNumber} is the number of more than one part: ` +
        matches.map((m) => `"${m.name}" in ${m.designCode}`).join(', '),
    )
  }
  return matches[0] ?? null
}

const listDesigns = async () => (await api('GET', '/designs')).designs

const latestFiles = async (itemId) =>
  (await api('GET', `/items/${itemId}/files`)).files.filter(
    (file) => file.isLatestVersion,
  )

const bomLines = async (itemId) =>
  (
    await api('GET', `/items/${itemId}/relationships`, {
      query: { type: 'BOM' },
    })
  ).relationships

// --------------------------------------------------------- the check-in file

async function readCheckIn(file) {
  let checkIn
  try {
    checkIn = JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    throw new Stop(`Could not read ${file}: ${error.message}`)
  }
  const problems = []
  if (typeof checkIn.design !== 'string') problems.push('"design" is missing')
  const parts = checkIn.parts ?? {}
  if (Object.keys(parts).length === 0) problems.push('"parts" is empty')

  for (const [key, part] of Object.entries(parts)) {
    for (const name of Object.keys(part)) {
      if (!PART_KEYS.has(name)) problems.push(`${key}: unknown field "${name}"`)
    }
    if (part.reuse) {
      if (!part.itemNumber) problems.push(`${key}: "reuse" needs "itemNumber"`)
      const extra = Object.keys(part).filter(
        (name) => name !== 'reuse' && name !== 'itemNumber',
      )
      if (extra.length > 0) {
        problems.push(
          `${key}: a reused part is never changed, so remove ${extra.join(', ')}`,
        )
      }
      continue
    }
    if (!part.name) problems.push(`${key}: "name" is missing`)
    if (!PART_TYPES.has(part.partType)) {
      problems.push(
        `${key}: "partType" is one of ${[...PART_TYPES].join(', ')}`,
      )
    }
    if (part.weight !== undefined && !part.weightUnit) {
      problems.push(`${key}: "weight" needs "weightUnit"`)
    }
    for (const field of ['step', 'source']) {
      if (part[field] && !existsSync(resolveIn(file, part[field]))) {
        problems.push(`${key}: no file at ${part[field]}`)
      }
    }
    for (const [child, quantity] of Object.entries(part.bom ?? {})) {
      if (!parts[child]) problems.push(`${key}: bom names unknown "${child}"`)
      if (!(quantity > 0)) problems.push(`${key}: bom quantity of ${child}`)
    }
  }
  if (problems.length > 0) {
    throw new Stop(`${file} has problems:\n- ${problems.join('\n- ')}`)
  }
  return checkIn
}

const resolveIn = (checkInFile, name) =>
  path.resolve(path.dirname(checkInFile), name)

const sha256 = (data) => createHash('sha256').update(data).digest('hex')

/**
 * What a STEP file says, without its FILE_NAME line. That line holds the time
 * of the export, so two exports of an unchanged part are different files.
 */
function stepContent(data) {
  return data
    .toString('latin1')
    .replace(/FILE_NAME\s*\((?:'(?:[^']|'')*'|[^'])*?\)\s*;/, '')
}

/**
 * A 3D Builds source file, without the comment that records its item number.
 * That comment is added after the first check-in, and is not a design change.
 */
const sourceContent = (data) =>
  data.toString('utf8').replace(/^[ \t]*\/\/ Cascadia: .*\r?\n/gm, '')

function contentHash(name, data) {
  if (/\.(step|stp)$/i.test(name)) return sha256(stepContent(data))
  if (/\.(part|asm)\.txt$/i.test(name)) return sha256(sourceContent(data))
  return sha256(data)
}

// ---------------------------------------------------------------- the plan

async function planFile(checkInFile, part, field, stored) {
  if (!part[field]) return null
  const file = resolveIn(checkInFile, part[field])
  const name = path.basename(file)
  const data = await readFile(file)
  const hash = contentHash(name, data)
  const current = stored.find((f) => f.originalFileName === name)
  if (current) {
    if (current.fileHash === sha256(data)) return null
    const response = await send('GET', `/files/${current.id}/download`)
    const before = Buffer.from(await response.arrayBuffer())
    if (contentHash(name, before) === hash) return null
  }
  return { field, file, name, hash, replaces: current ?? null }
}

/**
 * The part's stored STEP file, when it is current but has no viewer model: a
 * run that was cut short, or a conversion that failed.
 */
function unconvertedModel({ part, files }, stored) {
  if (!part.step || files.some((f) => f.field === 'step')) return null
  const name = path.basename(part.step)
  const model = stored.find((f) => f.originalFileName === name)
  const isConverted = stored.some(
    (f) => f.derivativeConverter && f.derivativeSourceFileId === model?.id,
  )
  return model && !isConverted ? model : null
}

function changedFields(part, item) {
  const changes = {}
  for (const field of ITEM_FIELDS) {
    const wanted = part[field]
    if (wanted === undefined) continue
    const now = item[field] ?? null
    const same =
      field === 'weight'
        ? now !== null && Number(wanted).toFixed(3) === Number(now).toFixed(3)
        : wanted === now
    if (!same) changes[field] = { from: now, to: wanted }
  }
  return changes
}

async function makePlan(checkInFile) {
  const checkIn = await readCheckIn(checkInFile)
  const design = (await listDesigns()).find((d) => d.code === checkIn.design)
  if (!design) {
    throw new Stop(
      `There is no design ${checkIn.design} that your key can see. Run "designs".`,
    )
  }
  const { protection } = await api('GET', `/designs/${design.id}/status`)

  const blockers = []
  const notes = []
  const entries = {}
  for (const [key, part] of Object.entries(checkIn.parts)) {
    const entry = {
      key,
      part,
      item: null,
      changes: {},
      files: [],
      convert: null,
      lines: [],
    }
    entries[key] = entry
    if (part.itemNumber) {
      const found = await findByNumber(part.itemNumber)
      if (!found) {
        blockers.push(`${key}: no part ${part.itemNumber} in Cascadia`)
        continue
      }
      entry.item = (await api('GET', `/items/${found.id}`)).item
      entry.designCode = found.designCode
      if (part.reuse) continue
      if (entry.item.designId !== design.id) {
        blockers.push(
          `${key}: ${part.itemNumber} belongs to ${found.designCode}, not ` +
            `${design.code}. Mark it "reuse": true to use it unchanged.`,
        )
        continue
      }
      entry.changes = changedFields(part, entry.item)
    } else {
      const twin = (await searchParts(part.name)).find(
        (item) => item.designId === design.id && item.name === part.name,
      )
      if (twin) {
        notes.push(
          `${key}: ${design.code} already has ${twin.itemNumber} with this ` +
            `exact name. If it is the same part, add its "itemNumber".`,
        )
      }
    }
    const stored = entry.item ? await latestFiles(entry.item.id) : []
    for (const field of ['source', 'step']) {
      const file = await planFile(checkInFile, part, field, stored)
      if (!file) continue
      entry.files.push(file)
      if (file.replaces?.isCheckedOut) {
        notes.push(
          `${key}: ${file.name} is checked out for editing. If you hold it, ` +
            'this check-in releases it; if someone else does, it will be refused.',
        )
      }
    }
    entry.convert = unconvertedModel(entry, stored)
    if (!part.step) notes.push(`${key}: has no STEP model`)
  }

  for (const entry of Object.values(entries)) {
    if (!entry.part.bom) continue
    const lines = entry.item ? await bomLines(entry.item.id) : []
    const kept = new Set()
    for (const [childKey, quantity] of Object.entries(entry.part.bom)) {
      const child = entries[childKey]
      const line = lines.find((l) => child.item && l.targetId === child.item.id)
      if (line) kept.add(line.id)
      if (!line) entry.lines.push({ childKey, quantity, line: null })
      else if (Number(line.quantity) !== quantity) {
        entry.lines.push({ childKey, quantity, line })
      }
    }
    for (const line of lines.filter((l) => !kept.has(l.id))) {
      const target = (await api('GET', `/items/${line.targetId}`)).item
      notes.push(
        `${entry.key}: its BOM in Cascadia also has ${target.itemNumber} ` +
          `"${target.name}", which is not in this check-in. It is left alone.`,
      )
    }
  }

  for (const entry of Object.values(entries)) {
    entry.isNew = !entry.part.itemNumber
    entry.isDifferent =
      entry.isNew ||
      Object.keys(entry.changes).length > 0 ||
      entry.files.length > 0 ||
      entry.lines.length > 0
    entry.isChanged = entry.isDifferent || entry.convert !== null
    if (!entry.isChanged) continue
    if (entry.isNew && protection.isMainBranchProtected) {
      blockers.push(
        `${entry.key}: ${design.code} has released parts, so a new part needs a change order`,
      )
    }
    if (!entry.item) continue
    const { editContext } = await api(
      'GET',
      `/items/${entry.item.id}/edit-context`,
    )
    if (editContext.isMainProtected || editContext.branchType !== 'main') {
      blockers.push(
        `${entry.key}: ${entry.item.itemNumber} can only be changed through a change order`,
      )
    }
    // Whoever holds it: the API does not say which user a key belongs to, and
    // a person's own open edit in the browser is not ours to write over either.
    if (editContext.checkedOutBy) {
      const who = editContext.checkedOutBy
      blockers.push(
        `${entry.key}: ${entry.item.itemNumber} is checked out by ` +
          `${who.name ?? who.email}, who has to check it in first`,
      )
    }
  }

  const text = describePlan(design, Object.values(entries), notes, blockers)
  const hashes = Object.values(entries).flatMap((e) =>
    e.files.map((f) => f.hash),
  )
  return {
    design,
    entries,
    blockers,
    notes,
    text,
    isEmpty: !Object.values(entries).some((e) => e.isChanged),
    code: sha256(JSON.stringify([text, hashes])).slice(0, 8),
  }
}

function describePlan(design, entries, notes, blockers) {
  const out = [`Check-in to ${design.code} "${design.name}"`, '']
  const label = (e) =>
    e.item
      ? `${e.item.itemNumber} "${e.part.name ?? e.item.name}"`
      : `"${e.part.name ?? e.part.itemNumber}"`
  const byKey = Object.fromEntries(entries.map((e) => [e.key, e]))
  const section = (title, list, describe) => {
    if (list.length === 0) return
    out.push(title)
    for (const e of list) {
      out.push(`- ${label(e)}`)
      for (const line of describe(e)) out.push(`    ${line}`)
    }
    out.push('')
  }
  const filesAndLines = (e) => [
    ...e.files.map((f) =>
      f.replaces
        ? `new version of ${f.name} (now version ${f.replaces.fileVersion})`
        : `upload ${f.name}`,
    ),
    ...(e.convert
      ? [`convert ${e.convert.originalFileName} for the 3D viewer`]
      : []),
    ...e.lines.map((l) =>
      l.line
        ? `BOM: ${label(byKey[l.childKey])}, ${Number(l.line.quantity)} -> ${l.quantity}`
        : `BOM: add ${l.quantity} x ${label(byKey[l.childKey])}`,
    ),
  ]

  section(
    'NEW',
    entries.filter((e) => e.isNew),
    (e) => [
      ITEM_FIELDS.filter((f) => f !== 'name' && f !== 'weightUnit')
        .filter((f) => e.part[f] !== undefined)
        .map((f) =>
          f === 'weight' ? `${e.part.weight} ${e.part.weightUnit}` : e.part[f],
        )
        .join(', '),
      ...filesAndLines(e),
    ],
  )
  section(
    'CHANGED',
    entries.filter((e) => e.isChanged && !e.isNew),
    (e) => [
      ...Object.entries(e.changes).map(
        ([field, { from, to }]) =>
          `${field}: ${field === 'weight' && from ? Number(from) : (from ?? '(empty)')} -> ${to}`,
      ),
      ...filesAndLines(e),
    ],
  )
  section(
    'REUSED, not changed',
    entries.filter((e) => e.part.reuse),
    (e) => (e.item ? [`from ${e.designCode}, ${e.item.state}`] : []),
  )
  section(
    'ALREADY UP TO DATE',
    entries.filter((e) => !e.isChanged && !e.part.reuse),
    () => [],
  )
  if (notes.length > 0) out.push('NOTES', ...notes.map((n) => `- ${n}`), '')
  if (blockers.length > 0) {
    out.push('CANNOT CHECK IN', ...blockers.map((b) => `- ${b}`), '')
  }
  return out.join('\n')
}

// ------------------------------------------------------------- the check-in

async function createParts(plan, checkInFile) {
  const fresh = Object.values(plan.entries).filter((e) => e.isNew)
  if (fresh.length === 0) return
  const rows = fresh.map(({ part }) => {
    const row = {}
    for (const field of ITEM_FIELDS) {
      if (part[field] !== undefined) row[field] = String(part[field])
    }
    return row
  })
  const { jobId } = await api('POST', '/import/parts', {
    json: { designId: plan.design.id, rows },
  })
  let result
  try {
    result = await waitForJob(jobId, 'Creating the parts', IMPORT_TIMEOUT_MS)
  } catch (error) {
    if (error instanceof Stop) {
      error.message +=
        '\nBefore checking in again, search Cascadia for these parts. If they ' +
        'are there, add their item numbers to the check-in file, or they ' +
        'will be created twice.'
    }
    throw error
  }

  // Saved before anything else is written: these numbers are the only thing
  // that stops the next run from creating the same parts again.
  const checkIn = JSON.parse(await readFile(checkInFile, 'utf8'))
  for (const { rowNumber, itemNumber } of result.createdItems) {
    const { key } = fresh[rowNumber - FIRST_IMPORT_ROW]
    checkIn.parts[key] = { itemNumber, ...checkIn.parts[key] }
    console.log(`created ${itemNumber} "${checkIn.parts[key].name}"`)
  }
  await writeFile(checkInFile, `${JSON.stringify(checkIn, null, 2)}\n`)

  if (result.failedRows.length > 0) {
    throw new Stop(
      `Cascadia refused some parts:\n${JSON.stringify(result.failedRows, null, 2)}`,
    )
  }
}

async function storeFile(itemId, file, sourceFileId) {
  const form = new FormData()
  const blob = new Blob([await readFile(file.file)])
  if (file.replaces) {
    // Already locked: either a run that was cut short here, which this
    // finishes, or somebody else, whom the check-in refuses to overrule.
    if (!file.replaces.isCheckedOut) {
      await api('POST', `/files/${file.replaces.id}/checkout`, { json: {} })
    }
    form.set('file', blob, file.name)
    if (sourceFileId) form.set('derivativeSourceFileId', sourceFileId)
    const { newVersion } = await api(
      'POST',
      `/files/${file.replaces.id}/checkin`,
      { form },
    )
    return newVersion
  }
  form.set('file0', blob, file.name)
  if (sourceFileId) form.set('file0_derivativeSourceFileId', sourceFileId)
  const { files } = await api('POST', `/items/${itemId}/files/upload`, { form })
  return files[0]
}

async function applyPlan(checkInFile, approved) {
  let plan = await makePlan(checkInFile)
  if (plan.blockers.length > 0) {
    throw new Stop(`${plan.text}\nNothing was written.`)
  }
  if (plan.isEmpty) {
    console.log('Cascadia already matches this check-in. Nothing to do.')
    return
  }
  if (plan.code !== approved) {
    throw new Stop(
      `${plan.text}\nThis is not the plan that was approved (code ` +
        `${approved ?? 'missing'}). Nothing was written. Show the plan above ` +
        `and ask again; its code is ${plan.code}.`,
    )
  }

  await createParts(plan, checkInFile)
  // Planned again so that every part, new ones included, has its id.
  plan = await makePlan(checkInFile)

  const toConvert = []
  for (const entry of Object.values(plan.entries)) {
    const { item, changes, files, part } = entry
    if (Object.keys(changes).length > 0) {
      const json = Object.fromEntries(
        Object.entries(changes).map(([field, { to }]) => [field, String(to)]),
      )
      await api('PUT', `/items/${item.id}`, { json })
      console.log(`updated ${item.itemNumber}: ${Object.keys(json).join(', ')}`)
    }
    for (const file of files) {
      const source =
        file.field === 'step' && part.source
          ? (await latestFiles(item.id)).find(
              (f) => f.originalFileName === path.basename(part.source),
            )
          : null
      const stored = await storeFile(item.id, file, source?.id)
      console.log(
        `stored ${file.name} on ${item.itemNumber}, version ${stored.fileVersion}`,
      )
      if (file.field === 'step') toConvert.push(stored)
    }
    if (entry.convert) toConvert.push(entry.convert)
  }

  const newLines = []
  for (const entry of Object.values(plan.entries)) {
    if (entry.lines.length === 0) continue
    const existing = await bomLines(entry.item.id)
    let findNumber = Math.max(0, ...existing.map((l) => l.findNumber ?? 0))
    for (const { childKey, quantity, line } of entry.lines) {
      if (line) {
        await api('PUT', `/relationships/${line.id}`, { json: { quantity } })
        console.log(`updated a BOM quantity on ${entry.item.itemNumber}`)
        continue
      }
      findNumber += 1
      newLines.push({
        sourceId: entry.item.id,
        targetId: plan.entries[childKey].item.id,
        relationshipType: 'BOM',
        quantity: String(quantity),
        findNumber,
      })
    }
  }
  for (let i = 0; i < newLines.length; i += 500) {
    const relationships = newLines.slice(i, i + 500)
    const result = await api('POST', '/relationships/batch-create', {
      json: { relationships },
    })
    console.log(`BOM lines: ${JSON.stringify(result.summary ?? result)}`)
  }

  // Last, and never fatal: the parts are complete without a viewer model, and
  // the next plan offers any conversion that is still missing.
  const failed = []
  const convert = async ({ id, originalFileName: name }) => {
    try {
      const { jobId } = await api('POST', `/files/${id}/convert`, {
        json: { outputFormats: ['glb'] },
      })
      await waitForJob(jobId, `Converting ${name}`, CONVERT_TIMEOUT_MS)
      console.log(`converted ${name} for the 3D viewer`)
    } catch (error) {
      if (!(error instanceof Stop)) throw error
      failed.push(error.message)
    }
  }
  await Promise.all(toConvert.map(convert))

  const after = await makePlan(checkInFile)
  console.log('')
  if (failed.length > 0)
    console.log(`NOT CONVERTED\n- ${failed.join('\n- ')}\n`)
  if (!Object.values(after.entries).some((e) => e.isDifferent)) {
    console.log('Checked: Cascadia now matches this check-in.')
    for (const { key, item } of Object.values(after.entries)) {
      console.log(`${item.itemNumber}\t${key}\t${item.name}`)
    }
    for (const note of after.notes) console.log(`Note: ${note}`)
  } else {
    throw new Stop(
      `Cascadia still differs from this check-in:\n\n${after.text}`,
    )
  }
}

// ------------------------------------------------------------- the commands

const describeItem = (item) =>
  [
    item.itemNumber,
    `rev ${item.revision}`,
    item.state,
    item.designCode,
    item.name,
    item.material,
  ]
    .filter(Boolean)
    .join(' | ')

async function getPart(itemNumber, outDir) {
  const found = await findByNumber(itemNumber)
  if (!found) throw new Stop(`There is no part ${itemNumber} your key can see.`)
  const { item } = await api('GET', `/items/${found.id}`)
  console.log(describeItem({ ...item, designCode: found.designCode }))
  if (item.description) console.log(item.description)
  if (item.weight)
    console.log(`weight: ${Number(item.weight)} ${item.weightUnit}`)
  for (const line of await bomLines(item.id)) {
    const child = (await api('GET', `/items/${line.targetId}`)).item
    console.log(`BOM: ${Number(line.quantity)} x ${describeItem(child)}`)
  }
  for (const file of await latestFiles(item.id)) {
    // Made by Cascadia from a file that is listed too. One from an earlier
    // version stays "latest" under the same name, so it could win here.
    if (file.derivativeConverter) continue
    console.log(`file: ${file.originalFileName}, version ${file.fileVersion}`)
    if (!outDir) continue
    await mkdir(outDir, { recursive: true })
    const response = await send('GET', `/files/${file.id}/download`)
    // The name comes from whoever uploaded the file: never let it pick a folder.
    const target = path.join(
      outDir,
      path.basename(file.originalFileName.replaceAll('\\', '/')),
    )
    await writeFile(target, Buffer.from(await response.arrayBuffer()))
    console.log(`  saved to ${target}`)
  }
}

async function main(argv) {
  const [command, subject, ...rest] = argv
  const option = (name) => {
    const at = rest.indexOf(name)
    return at === -1 ? undefined : rest[at + 1]
  }
  if (command === 'designs') {
    for (const d of await listDesigns()) {
      console.log(`${d.code} | ${d.designType} | ${d.name}`)
    }
  } else if (command === 'search' && subject) {
    const exact = await findByNumber(subject)
    const items = exact ? [exact] : await searchParts(subject)
    for (const item of items) console.log(describeItem(item))
    if (items.length === 0) {
      console.log(
        'No match. Try fewer or shorter words: every word must match.',
      )
    }
  } else if (command === 'get' && subject) {
    await getPart(subject, option('--out'))
  } else if (command === 'plan' && subject) {
    const plan = await makePlan(subject)
    console.log(plan.text)
    if (plan.blockers.length > 0) process.exitCode = 1
    else if (plan.isEmpty) console.log('Nothing to check in.')
    else console.log(`Approval code: ${plan.code}`)
  } else if (command === 'apply' && subject) {
    await applyPlan(subject, option('--approve'))
  } else {
    throw new Stop(
      'Usage: cascadia.mjs designs | search TEXT | get NUMBER [--out DIR] | ' +
        'plan FILE | apply FILE --approve CODE',
    )
  }
}

try {
  await main(process.argv.slice(2))
} catch (error) {
  if (!(error instanceof Stop)) throw error
  console.error(error.message)
  process.exitCode = 1
}
