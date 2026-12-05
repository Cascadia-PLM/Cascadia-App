// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Wiring: a bought controller board joined to bought modules by wires.
 *
 * Not every design with firmware has a circuit board to design. A cart
 * steered by a joystick through an ESP32 dev board and two motor drivers has
 * nothing to lay out — and still has the question the board's pin map
 * answers: which pin does what. Without an answer the firmware picks its own
 * pins, nothing records what was picked, and whoever builds the product has
 * no list of what connects to what.
 *
 * So the Electronics stage plans the wiring instead, against the pinouts the
 * component catalog holds, and this file is what makes the plan checkable:
 * which BOM nodes are such controllers, and whether a plan is one that could
 * work — every wire lands on a terminal that exists, an analog signal is on a
 * pin with a converter, nothing drives an input-only pin, no 5 V output
 * reaches a 3.3 V input.
 *
 * Pure, and free of server imports: the workspace asks the same questions to
 * draw the stage path.
 */

import { findBoardNodes, findSoftwareNodes } from './board-brief'
import type {
  PinAssignment,
  WiringDesign,
  WiringModule,
  WiringNet,
  WiringPin,
} from '../multidomain-types'
import type { BomNodeDraft, DesignArtifacts } from '../types'

const CONTROLLER_NAME =
  /\b(esp-?32|esp-?8266|arduino|raspberry pi pico|pi pico|rp2040|teensy|nodemcu|devkit\w*|dev(?:elopment)? board|microcontroller board|feather)\b/i
/** Things named after a controller that are not one. */
const ACCESSORY_NAME =
  /\b(breakout|terminal|shield|carrier|adapter|cable|case|enclosure|mount|bracket|standoff|programmer|header|firmware|software)\b/i
const DEV_BOARD_NAME = /\b(devkit\w*|dev(?:elopment)? board)\b/i

/**
 * Bought controller boards with nothing designed around them: a purchased
 * part named as a development board, outside any circuit-board assembly, in
 * a BOM that has firmware to run on it. A design whose controller is soldered
 * to a custom board is the board path's, and finds nothing here.
 */
export function findWiredControllers(root: BomNodeDraft): Array<BomNodeDraft> {
  if (findSoftwareNodes(root).length === 0) return []
  const boards = new Set(findBoardNodes(root).map((n) => n.tempId))
  const found: Array<BomNodeDraft> = []
  const walk = (node: BomNodeDraft) => {
    if (boards.has(node.tempId)) return
    if (
      node.children.length === 0 &&
      node.partType === 'Purchase' &&
      CONTROLLER_NAME.test(node.name) &&
      (!ACCESSORY_NAME.test(node.name) || DEV_BOARD_NAME.test(node.name))
    ) {
      found.push(node)
    }
    node.children.forEach(walk)
  }
  walk(root)
  return found
}

/**
 * The wiring a firmware unit runs on: the one tied to it, else the only one
 * there is.
 */
export function wiringFor(
  artifacts: DesignArtifacts,
  softwareTempId: string,
): WiringDesign | undefined {
  const wirings = artifacts.electronics?.wirings ?? []
  return (
    wirings.find((w) => w.firmwareTempId === softwareTempId) ??
    (wirings.length === 1 ? wirings[0] : undefined)
  )
}

const norm = (text: string) => text.toLowerCase().replace(/[^a-z0-9+-]/g, '')

/**
 * The terminal a plan means by `name`: its label as printed, or — on a
 * controller — the bare pin number ("34" for GPIO34).
 */
export function findPin(
  module: Pick<WiringModule, 'pins'>,
  name: string,
): WiringPin | undefined {
  const wanted = norm(name)
  return (
    module.pins.find((p) => norm(p.label) === wanted) ??
    module.pins.find(
      (p) => p.frameworkPin !== undefined && norm(p.frameworkPin) === wanted,
    )
  )
}

type PinFunction = PinAssignment['function']

const OUTPUT_FUNCTIONS = new Set<PinFunction>([
  'gpio_out',
  'pwm',
  'uart_tx',
  'i2c_sda',
  'i2c_scl',
  'spi',
])

/** Capability a function needs when it cannot go on just any pin. */
const NEEDS: Partial<Record<PinFunction, string>> = {
  adc: 'adc',
  pwm: 'pwm',
  i2c_sda: 'i2c_sda',
  i2c_scl: 'i2c_scl',
  uart_tx: 'uart_tx',
  uart_rx: 'uart_rx',
  spi: 'spi',
}

/**
 * Why a controller pin cannot carry a function, or null when it can.
 * `anyPinPeripherals` is the controller's: an ESP32 routes I2C, SPI and UART
 * to any pin, so only the analog and output limits bind there.
 */
export function pinFunctionIssue(
  pin: WiringPin,
  fn: PinFunction,
  anyPinPeripherals: boolean,
): string | null {
  const caps = new Set(pin.capabilities ?? [])
  if (pin.kind !== 'io') {
    return `${pin.label} is not an IO pin (it is ${pin.kind.replace('_', ' ')}).`
  }
  if (caps.has('reserved')) {
    return `${pin.label} is in use on the board itself${pin.note ? ` (${pin.note})` : ''}; choose a free pin.`
  }
  if (caps.has('input_only') && OUTPUT_FUNCTIONS.has(fn)) {
    return `${pin.label} is input-only and cannot be a ${fn} signal.`
  }
  if (caps.has('strapping')) {
    return `${pin.label} is a boot strapping pin: what is wired to it can stop the board booting. Choose another pin.`
  }
  const need = NEEDS[fn]
  if (!need || caps.has(need)) return null
  if (anyPinPeripherals && need !== 'adc' && need !== 'pwm') return null
  return `${pin.label} cannot be a ${fn} signal: it has no ${need.replace('_', ' ')} function.`
}

export interface WiringCheckInput {
  controllerRef: string
  logicVoltage?: number
  anyPinPeripherals?: boolean
  modules: Array<WiringModule>
  nets: Array<WiringNet>
  pinMap: Array<PinAssignment>
}

/**
 * Everything wrong with a wiring plan that can be told without building it.
 * An empty list means the plan is consistent with the pinouts it was given —
 * which, for a module whose pinout was assumed, is the planner's own word.
 */
export function checkWiring(input: WiringCheckInput): Array<string> {
  const issues: Array<string> = []
  const byRef = new Map<string, WiringModule>()
  for (const module of input.modules) {
    if (byRef.has(module.ref)) {
      issues.push(`Two modules share the ref "${module.ref}".`)
    }
    byRef.set(module.ref, module)
  }
  const controller = byRef.get(input.controllerRef)
  if (!controller) {
    return [`The controller "${input.controllerRef}" is not among the modules.`]
  }

  // Where every terminal is connected, and what each net touches.
  const netOf = new Map<string, string>()
  const netNames = new Set<string>()
  const resolved = new Map<
    string,
    Array<{ module: WiringModule; pin: WiringPin }>
  >()
  for (const net of input.nets) {
    if (netNames.has(net.name)) issues.push(`Two nets are named "${net.name}".`)
    netNames.add(net.name)
    const ends: Array<{ module: WiringModule; pin: WiringPin }> = []
    for (const connection of net.connections) {
      const module = byRef.get(connection.ref)
      if (!module) {
        issues.push(
          `Net "${net.name}": "${connection.ref}" is not a module in this wiring.`,
        )
        continue
      }
      const pin = findPin(module, connection.pin)
      if (!pin) {
        issues.push(
          `Net "${net.name}": ${module.ref} (${module.name}) has no terminal "${connection.pin}". Its terminals: ${module.pins.map((p) => p.label).join(', ')}.`,
        )
        continue
      }
      const key = `${module.ref}:${pin.label}`
      const other = netOf.get(key)
      if (other && other !== net.name) {
        issues.push(
          `${module.ref} ${pin.label} is on both net "${other}" and net "${net.name}".`,
        )
      }
      netOf.set(key, net.name)
      ends.push({ module, pin })
    }
    if (net.connections.length < 2) {
      issues.push(`Net "${net.name}" has only one end.`)
    }
    resolved.set(net.name, ends)
  }

  // The pin map: each signal on a real controller pin that can carry it.
  const mapped = new Map<string, string>()
  for (const entry of input.pinMap) {
    const ends = resolved.get(entry.net)
    if (!ends) {
      issues.push(
        `pinMap "${entry.signal}": net "${entry.net}" is not in the wiring.`,
      )
      continue
    }
    const pin = findPin(controller, entry.mcuPin)
    if (!pin) {
      issues.push(
        `pinMap "${entry.signal}": the controller has no pin "${entry.mcuPin}".`,
      )
      continue
    }
    if (!ends.some((e) => e.module === controller && e.pin === pin)) {
      issues.push(
        `pinMap "${entry.signal}": controller pin ${pin.label} is not on net "${entry.net}".`,
      )
    }
    const taken = mapped.get(pin.label)
    if (taken && taken !== entry.signal) {
      issues.push(
        `Controller pin ${pin.label} is assigned to both "${taken}" and "${entry.signal}".`,
      )
    }
    mapped.set(pin.label, entry.signal)
    const why = pinFunctionIssue(
      pin,
      entry.function,
      input.anyPinPeripherals ?? false,
    )
    if (why) issues.push(`pinMap "${entry.signal}": ${why}`)
  }

  for (const [name, ends] of resolved) {
    for (const end of ends) {
      // A wired IO pin the firmware has no name for does nothing.
      if (
        end.module === controller &&
        end.pin.kind === 'io' &&
        !mapped.has(end.pin.label)
      ) {
        issues.push(
          `Controller pin ${end.pin.label} is wired (net "${name}") but has no pinMap entry.`,
        )
      }
    }
    // A module output above the controller's logic level, straight into it.
    const limit = input.logicVoltage
    if (limit !== undefined) {
      const onController = ends.find(
        (e) => e.module === controller && e.pin.kind === 'io',
      )
      const hot = ends.find(
        (e) =>
          e.module !== controller &&
          (e.pin.kind === 'output' || e.pin.kind === 'power_out') &&
          e.pin.voltage !== undefined &&
          e.pin.voltage > limit + 0.3,
      )
      if (onController && hot) {
        issues.push(
          `Net "${name}": ${hot.module.ref} ${hot.pin.label} is ${hot.pin.voltage} V, above the controller's ${limit} V logic on ${onController.pin.label}. Use a divider or a level shifter, or power that module from ${limit} V.`,
        )
      }
    }
    // Two different supplies joined.
    const rails = ends.filter(
      (e) => e.pin.kind === 'power_out' && e.pin.voltage !== undefined,
    )
    const first = rails[0]
    const clash = rails.find((e) => e.pin.voltage !== first?.pin.voltage)
    if (first && clash) {
      issues.push(
        `Net "${name}" joins two supplies: ${first.module.ref} ${first.pin.label} (${first.pin.voltage} V) and ${clash.module.ref} ${clash.pin.label} (${clash.pin.voltage} V).`,
      )
    }
  }

  // Power and a common ground: a signal with no return is not a signal.
  for (const module of input.modules) {
    const wired = (kind: WiringPin['kind']) =>
      module.pins.some(
        (p) => p.kind === kind && netOf.has(`${module.ref}:${p.label}`),
      )
    const has = (kind: WiringPin['kind']) =>
      module.pins.some((p) => p.kind === kind)
    const inUse = module.pins.some((p) => netOf.has(`${module.ref}:${p.label}`))
    if (!inUse) {
      issues.push(
        `${module.ref} (${module.name}) is listed but nothing is wired to it.`,
      )
      continue
    }
    if (has('ground') && !wired('ground')) {
      issues.push(`${module.ref} (${module.name}) has no ground connection.`)
    }
    if (
      module === controller &&
      !wired('power_in') &&
      !module.pins.some(
        (p) => p.kind === 'power_out' && netOf.has(`${module.ref}:${p.label}`),
      )
    ) {
      issues.push(
        `The controller has no supply connection; USB alone will not power it in the product.`,
      )
    }
  }

  return issues
}

function leavesUnder(
  node: BomNodeDraft,
  into = new Set<string>(),
): Set<string> {
  into.add(node.tempId)
  for (const child of node.children) leavesUnder(child, into)
  return into
}

/**
 * The nets of a wiring that are made while building `assembly`: those whose
 * modules are all inside it and not all inside one of its sub-assemblies —
 * which is where that wire was run already. A wire from a controller in an
 * electronics box to a motor on the frame belongs to the assembly that first
 * holds both.
 */
export function netsOwnedBy(
  assembly: BomNodeDraft,
  wiring: WiringDesign,
): Array<WiringNet> {
  const here = leavesUnder(assembly)
  const below = assembly.children
    .filter((child) => child.children.length > 0)
    .map((child) => leavesUnder(child))
  const tempIdOf = new Map(wiring.modules.map((m) => [m.ref, m.bomTempId]))
  return wiring.nets.filter((net) => {
    const ids = net.connections
      .map((c) => tempIdOf.get(c.ref))
      .filter((id): id is string => !!id)
    if (ids.length === 0 || !ids.every((id) => here.has(id))) return false
    return !below.some((inside) => ids.every((id) => inside.has(id)))
  })
}

/** A wiring as the briefs downstream of it read it: who is wired to whom. */
export function describeWiring(wiring: WiringDesign): string {
  const lines: Array<string> = []
  lines.push(
    `Controller: ${wiring.name}${wiring.platformBoard ? ` (PlatformIO board ${wiring.platformBoard})` : ''}${wiring.logicVoltage ? `, ${wiring.logicVoltage} V logic` : ''}.`,
  )
  lines.push('Modules:')
  for (const module of wiring.modules) {
    lines.push(
      `- ${module.ref}: ${module.name}${module.pinoutSource === 'assumed' ? ' (pinout assumed, not from the catalog)' : ''}`,
    )
  }
  lines.push('Wires:')
  for (const net of wiring.nets) {
    lines.push(
      `- ${net.name}: ${net.connections.map((c) => `${c.ref} ${c.pin}`).join(' — ')}${net.wireAwg ? ` (${net.wireAwg} AWG)` : ''}${net.note ? ` — ${net.note}` : ''}`,
    )
  }
  return lines.join('\n')
}

/**
 * Whether a wired part is a loose passive — a resistor, a capacitor, a diode —
 * rather than something with a function of its own. The review lists these
 * apart, so that twenty dividers and pull-ups do not bury the five parts a
 * reader is looking for.
 */
export function isLoosePassive(
  part: Pick<WiringModule, 'name' | 'role'>,
): boolean {
  return /\b(resistors?|capacitors?|diodes?|tvs|ferrite|inductors?)\b/i.test(
    `${part.name} ${part.role ?? ''}`,
  )
}

/** The name of every line of a BOM, by tempId. */
export function bomLineNames(root: BomNodeDraft): Map<string, string> {
  const names = new Map<string, string>()
  const walk = (node: BomNodeDraft) => {
    names.set(node.tempId, node.name)
    node.children.forEach(walk)
  }
  walk(root)
  return names
}
