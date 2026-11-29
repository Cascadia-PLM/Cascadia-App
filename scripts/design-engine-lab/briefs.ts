// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * From-scratch design briefs for the design-engine lab.
 *
 * Each brief is what a user would type into a new collaborative session, plus
 * the facts the simulated user answers clarifications from. `expect` lists
 * what a complete design must contain — the checklist the report scores BOM
 * completeness against, written before any run so it cannot drift toward what
 * the engine happens to produce.
 */

export interface LabBrief {
  id: string
  description: string
  /** What the simulated user knows; answers to clarifications come from here. */
  persona: string
  /** Things a complete BOM must account for (matched loosely by the report). */
  expect: Array<{ label: string; anyOf: Array<string> }>
}

const SHOP = `Shop: one FDM printer (Prusa MK4-class, 250 x 210 x 220 mm, 0.4 mm nozzle, PLA and PETG), a drill press, hand tools, a soldering iron. No CNC, no laser. Buy standard hardware and electronics off the shelf. Metric fasteners. Hobby budget (under $150). Prefer in-house printed parts; purchase anything that is a standard component.`

export const BRIEFS: Array<LabBrief> = [
  {
    id: 'pan-tilt',
    description:
      'A desktop pan-tilt mount for a Raspberry Pi Camera Module 3. Two MG90S micro servos (one pan, one tilt), a weighted printed base about 80 mm across, a pan platform that rotates on the pan servo, a tilt cradle that holds the camera board on its four M2 mounting holes, and cable relief for the ribbon cable. Pan range 180 degrees, tilt range 90 degrees. Everything custom is 3D printed.',
    persona: `${SHOP} Servos are MG90S with the stock horns and screws. The camera is the standard (not wide) Camera Module 3: 25 x 24 mm board, M2 holes on a 21 x 12.5 mm pattern. Servos are driven by an external controller that is out of scope; only the mechanical mount and the fasteners and servos themselves are in scope. Base can be weighted with M8 steel nuts pressed into pockets.`,
    expect: [
      { label: 'Two servos', anyOf: ['servo', 'mg90'] },
      { label: 'Printed base', anyOf: ['base'] },
      { label: 'Pan platform / bracket', anyOf: ['pan'] },
      { label: 'Tilt cradle / camera holder', anyOf: ['tilt', 'cradle'] },
      { label: 'Camera module', anyOf: ['camera'] },
      { label: 'Camera M2 fasteners', anyOf: ['m2'] },
      {
        label: 'Servo mounting screws',
        anyOf: ['servo screw', 'self-tapping', 'm2.5', 'servo mounting'],
      },
      { label: 'Servo horns', anyOf: ['horn'] },
      {
        label: 'Base weight / ballast',
        anyOf: ['weight', 'ballast', 'm8', 'nut'],
      },
      { label: 'Feet / anti-slip', anyOf: ['feet', 'foot', 'pad', 'bumper'] },
    ],
  },
  {
    id: 'linear-axis',
    description:
      'A benchtop belt-driven single-axis linear stage with 300 mm of travel. A 2040 aluminium T-slot extrusion as the beam, an MGN12H linear rail and carriage on top, a NEMA 17 stepper at one end driving a GT2 6 mm belt over a 20-tooth pulley, an idler with belt tensioning at the other end, a carriage plate with a belt clamp and a 4x M5 mounting pattern for a payload of up to 2 kg, and two end-stop switches. Printed motor mount, idler mount, carriage plate and feet.',
    persona: `${SHOP} Extrusion is 2040 V-slot or T-slot, cut to length by the supplier. Rail is MGN12H, 400 mm long. Motor is a standard NEMA 17 (42 mm, 5 mm D-shaft, 31 mm bolt pattern, M3). Belt is GT2 6 mm open-ended, clamped at the carriage. Idler is a 20T GT2 toothed idler on an M5 bolt, tensioned by sliding the idler mount. End stops are microswitches (e.g. Omron SS-5GL). The stepper driver and controller are out of scope. T-nuts and M5 button-head screws for the extrusion; M3 for the rail and motor.`,
    expect: [
      { label: 'Extrusion beam', anyOf: ['extrusion', '2040'] },
      { label: 'Linear rail', anyOf: ['rail', 'mgn12'] },
      {
        label: 'Rail carriage block',
        anyOf: ['carriage block', 'mgn12h', 'bearing block', 'carriage'],
      },
      { label: 'Stepper motor', anyOf: ['nema', 'stepper'] },
      { label: 'Drive pulley', anyOf: ['pulley'] },
      { label: 'Idler', anyOf: ['idler'] },
      { label: 'Timing belt', anyOf: ['belt'] },
      { label: 'Motor mount', anyOf: ['motor mount', 'motor bracket'] },
      { label: 'Idler mount / tensioner', anyOf: ['idler mount', 'tension'] },
      { label: 'Carriage plate', anyOf: ['carriage plate', 'payload plate'] },
      { label: 'Belt clamp', anyOf: ['clamp'] },
      {
        label: 'End-stop switches',
        anyOf: ['switch', 'end stop', 'endstop', 'end-stop'],
      },
      { label: 'T-nuts', anyOf: ['t-nut', 't nut', 'tnut'] },
      { label: 'M5 fasteners', anyOf: ['m5'] },
      { label: 'M3 fasteners', anyOf: ['m3'] },
      { label: 'Feet', anyOf: ['feet', 'foot'] },
    ],
  },
  {
    id: 'pi-enclosure',
    description:
      'A wall-mountable enclosure for a Raspberry Pi 4 Model B with a 30 mm cooling fan. Two-piece printed shell: a base with four M2.5 standoffs on the Pi mounting pattern and a snap-or-screw lid with a fan mount and vent slots. Cut-outs for USB-C power, both micro-HDMI ports, the audio jack, the USB and Ethernet ports, and the microSD slot. Two keyhole slots on the back for wall screws. The lid is held with four M3 screws into heat-set inserts.',
    persona: `${SHOP} The Pi 4B board is 85 x 56 mm with M2.5 holes on a 58 x 49 mm pattern. Fan is a 30 x 30 x 7 mm 5 V fan on M3 screws at 24 mm pitch, mounted in the lid over the CPU. Heat-set inserts are M3 x 4 mm brass (4.2 mm outer). Wall thickness 2 mm. The Pi itself is included in the BOM as a purchased item so the assembly shows it. No GPIO access needed.`,
    expect: [
      { label: 'Enclosure base', anyOf: ['base', 'bottom'] },
      { label: 'Enclosure lid', anyOf: ['lid', 'cover', 'top'] },
      { label: 'Raspberry Pi board', anyOf: ['raspberry', 'pi 4'] },
      { label: 'Cooling fan', anyOf: ['fan'] },
      { label: 'Heat-set inserts', anyOf: ['insert'] },
      { label: 'Lid screws M3', anyOf: ['m3'] },
      { label: 'Board screws M2.5', anyOf: ['m2.5'] },
      { label: 'Fan screws', anyOf: ['fan screw', 'm3'] },
    ],
  },
]

export function getBrief(id: string): LabBrief {
  const brief = BRIEFS.find((b) => b.id === id)
  if (!brief) {
    throw new Error(
      `Unknown brief "${id}". Known: ${BRIEFS.map((b) => b.id).join(', ')}`,
    )
  }
  return brief
}
