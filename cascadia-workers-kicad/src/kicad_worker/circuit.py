# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Circuit validation and pin resolution. Pure: needs a library *lookup*,
not KiCad.

Everything here is about turning what a model wrote into something exact, and
saying precisely what is wrong when it cannot be: an issue names the
component, the pin and the alternatives, because the reader is an LLM that
will fix the circuit from the text alone.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional, Protocol

from .library import FootprintInfo, Pin, SymbolInfo
from .models import Circuit

_REF = re.compile(r"^[A-Za-z_#]+[0-9]+[A-Za-z]?$")
_NUMERIC = re.compile(r"^[A-Za-z]{0,2}[0-9]+$")
MAX_PINS_LISTED = 80


class Lookup(Protocol):
    def get_symbol(self, lib_id: str) -> Optional[SymbolInfo]: ...

    def get_footprint(self, lib_id: str) -> Optional[FootprintInfo]: ...

    def suggest(self, kind: str, lib_id: str, limit: int = 3) -> list: ...


@dataclass
class ResolvedComponent:
    ref: str
    value: str
    symbol: SymbolInfo
    footprint: Optional[FootprintInfo]
    footprint_id: str
    description: str = ""
    fields: dict = field(default_factory=dict)
    dnp: bool = False
    # pin number -> net name, for every pin that is in a net
    pin_nets: dict = field(default_factory=dict)
    no_connects: set = field(default_factory=set)


@dataclass
class ResolvedCircuit:
    name: str
    components: list
    # net name -> [(ref, pin number)], in first-seen order
    nets: dict
    power_flags: list
    issues: list

    @property
    def ok(self) -> bool:
        return not self.issues

    def component(self, ref: str) -> Optional[ResolvedComponent]:
        for component in self.components:
            if component.ref == ref:
                return component
        return None


def describe_pins(symbol: SymbolInfo) -> str:
    """``1(VI) 2(GND) 3(VO)`` — the pin list an issue hands back."""
    seen: list = []
    for pin in symbol.pins:
        label = pin.number if pin.name in ("", "~") else f"{pin.number}({pin.name})"
        if label not in seen:
            seen.append(label)
    shown = seen[:MAX_PINS_LISTED]
    suffix = f" … and {len(seen) - len(shown)} more" if len(seen) > len(shown) else ""
    return " ".join(shown) + suffix


def _same_place(pins: list) -> bool:
    first = pins[0]
    return all(
        (p.x, p.y, p.unit) == (first.x, first.y, first.unit) for p in pins[1:]
    )


def resolve_pin(symbol: SymbolInfo, pin: str) -> tuple:
    """Resolve a pin number or name to pin numbers.

    Returns ``(numbers, error)``; exactly one is meaningful. A number wins
    over a name. A name carried by several pins is ambiguous unless they are
    stacked at one point of the symbol (KiCad draws e.g. a module's four GND
    pads as one visible pin with three hidden ones under it) — those are one
    electrical node, so the name resolves to all of them.
    """
    wanted = pin.strip()
    by_number = [p for p in symbol.pins if p.number == wanted]
    if by_number:
        return [wanted], None
    by_name = [p for p in symbol.pins if p.name == wanted and p.name not in ("", "~")]
    if not by_name:
        lowered = wanted.lower()
        by_name = [
            p
            for p in symbol.pins
            if p.name not in ("", "~")
            and (
                p.name.lower() == lowered
                # `IO1` for a pin KiCad names `TXD0/IO1`
                or lowered in [part.lower() for part in p.name.split("/")]
            )
        ]
    if not by_name:
        return [], (
            f"has no pin '{wanted}' on symbol {symbol.lib_id}. "
            f"Its pins are: {describe_pins(symbol)}"
        )
    numbers: list = []
    for p in by_name:
        if p.number not in numbers:
            numbers.append(p.number)
    if len(numbers) == 1 or _same_place(by_name):
        return numbers, None
    return [], (
        f"pin name '{wanted}' is ambiguous on symbol {symbol.lib_id}: pins "
        f"{', '.join(numbers)} all carry it. Use pin numbers, one connection per pin"
    )


def check_pads(ref: str, symbol: SymbolInfo, footprint: FootprintInfo) -> list:
    """A footprint must have a pad for every pin, and no stray numbered pads.

    Compared as *sets of pad numbers*, not raw counts: a SOT-223's tab repeats
    pad 2 and a module's thermal pad is nine copper islands all numbered 39.
    Extra pads whose name is not a number (``MP``, ``SH``, ``S1``: mounting
    and shield tabs) are allowed — connector symbols routinely omit them.
    """
    pins = {p.number for p in symbol.pins if p.number}
    pads = set(footprint.pads)
    issues: list = []
    missing = sorted(pins - pads, key=_pad_sort)
    extra = sorted((p for p in pads - pins if _NUMERIC.match(p)), key=_pad_sort)
    if missing:
        issues.append(
            f"{ref}: footprint {footprint.lib_id} has {len(pads)} pads "
            f"({_short(sorted(pads, key=_pad_sort))}) but symbol {symbol.lib_id} has "
            f"{len(pins)} pins; no pad for pin(s) {_short(missing)}. Pick a footprint "
            f"with matching pad numbers"
            + (
                f" (the symbol's footprint filters: {' '.join(symbol.footprint_filters)})"
                if symbol.footprint_filters
                else ""
            )
        )
    elif extra:
        issues.append(
            f"{ref}: footprint {footprint.lib_id} has {len(pads)} pads but symbol "
            f"{symbol.lib_id} has only {len(pins)} pins; pad(s) {_short(extra)} would be "
            f"left unconnected. Pick a footprint with {len(pins)} pads"
            + (
                f" (the symbol's footprint filters: {' '.join(symbol.footprint_filters)})"
                if symbol.footprint_filters
                else ""
            )
        )
    return issues


def _pad_sort(value: str) -> tuple:
    match = re.match(r"^([A-Za-z]*)([0-9]*)(.*)$", value)
    assert match is not None
    return (match.group(1), int(match.group(2)) if match.group(2) else -1, match.group(3))


def _short(values: list, limit: int = 12) -> str:
    shown = ", ".join(values[:limit])
    return shown + (f", … ({len(values)} total)" if len(values) > limit else "")


def _unknown(kind: str, ref: str, lib_id: str, lookup: Lookup) -> str:
    try:
        suggestions = lookup.suggest(kind, lib_id, 3)
    except Exception:  # a suggestion is a courtesy, never a reason to fail
        suggestions = []
    hint = (
        f" Closest matches: {', '.join(suggestions)}."
        if suggestions
        else " No close match; search the library (ecad.library.search)."
    )
    form = "" if ":" in lib_id else " A library id has the form 'Library:Name'."
    return f"{ref}: unknown {kind} '{lib_id}'.{form}{hint}"


def resolve_circuit(circuit: Circuit, lookup: Lookup) -> ResolvedCircuit:
    issues: list = []
    components: list = []
    by_ref: dict = {}

    for comp in circuit.components:
        ref = comp.ref.strip()
        if not ref:
            issues.append("a component has an empty ref")
            continue
        if ref in by_ref:
            issues.append(
                f"duplicate ref '{ref}': used by {by_ref[ref].symbol.lib_id} and "
                f"{comp.symbol}. Every component needs its own reference designator"
            )
            continue
        if not _REF.match(ref):
            issues.append(
                f"{ref}: a ref must be letters followed by a number (R1, U3, J12); "
                f"KiCad treats anything else as unannotated"
            )
        symbol = lookup.get_symbol(comp.symbol)
        if symbol is None:
            issues.append(_unknown("symbol", ref, comp.symbol, lookup))
        footprint = None
        if not comp.footprint:
            default = symbol.default_footprint if symbol else ""
            issues.append(
                f"{ref}: no footprint given"
                + (f". The symbol's default is {default}" if default else "")
            )
        else:
            footprint = lookup.get_footprint(comp.footprint)
            if footprint is None:
                issues.append(_unknown("footprint", ref, comp.footprint, lookup))
        if symbol is None:
            continue
        if symbol.is_power:
            issues.append(
                f"{ref}: {symbol.lib_id} is a power symbol, not a component. Name the "
                f"net instead (and list it in powerFlags if nothing drives it)"
            )
            continue
        if footprint is not None:
            issues.extend(check_pads(ref, symbol, footprint))
        resolved = ResolvedComponent(
            ref=ref,
            value=comp.value,
            symbol=symbol,
            footprint=footprint,
            footprint_id=comp.footprint,
            description=comp.description or "",
            fields=dict(comp.fields or {}),
            dnp=bool(comp.dnp),
        )
        by_ref[ref] = resolved
        components.append(resolved)

    known_refs = {c.ref.strip() for c in circuit.components}

    def lookup_pin(where: str, ref: str, pin: str) -> list:
        component = by_ref.get(ref)
        if component is None:
            if ref not in known_refs:
                issues.append(
                    f"{where}: no component '{ref}' in the circuit "
                    f"(components: {_short(sorted(by_ref), 30)})"
                )
            # else: the component itself already failed with its own issue
            return []
        numbers, error = resolve_pin(component.symbol, pin)
        if error:
            issues.append(f"{where}: {ref} {error}")
        return numbers

    nets: dict = {}
    for net in circuit.nets:
        name = net.name.strip()
        if not name:
            issues.append("a net has an empty name")
            continue
        if name in nets:
            issues.append(f"net '{name}' is listed twice; merge its connections into one net")
            continue
        members: list = []
        nets[name] = members
        for conn in net.connections:
            ref = conn.ref.strip()
            for number in lookup_pin(f"net '{name}'", ref, conn.pin):
                component = by_ref[ref]
                current = component.pin_nets.get(number)
                if current is None:
                    component.pin_nets[number] = name
                    members.append((ref, number))
                elif current != name:
                    issues.append(
                        f"{ref} pin {number} is in two nets, '{current}' and '{name}'. "
                        f"A pin belongs to one net; if they are the same node, use one name"
                    )

    for nc in circuit.noConnects or []:
        ref = nc.ref.strip()
        for number in lookup_pin("noConnects", ref, nc.pin):
            component = by_ref[ref]
            if number in component.pin_nets:
                issues.append(
                    f"{ref} pin {number} is listed in noConnects but is also in net "
                    f"'{component.pin_nets[number]}'"
                )
            else:
                component.no_connects.add(number)

    # Pins stacked on one point of the symbol are one node in the schematic
    # whether or not the circuit says so; carry the net to the hidden ones so
    # the board's pads agree with the schematic.
    for component in components:
        groups: dict = {}
        for pin in component.symbol.pins:
            groups.setdefault((pin.x, pin.y, pin.unit), []).append(pin)
        for group in groups.values():
            if len(group) < 2:
                continue
            named = {component.pin_nets[p.number] for p in group if p.number in component.pin_nets}
            if len(named) == 1:
                net_name = next(iter(named))
                for pin in group:
                    if pin.number not in component.pin_nets:
                        component.pin_nets[pin.number] = net_name
                        component.no_connects.discard(pin.number)
                        nets[net_name].append((component.ref, pin.number))
            elif len(named) > 1:
                issues.append(
                    f"{component.ref}: pins {', '.join(p.number for p in group)} are "
                    f"stacked on one point of symbol {component.symbol.lib_id} and are "
                    f"one node, but the circuit puts them in different nets "
                    f"({', '.join(sorted(named))})"
                )

    power_flags: list = []
    for flag in circuit.powerFlags or []:
        name = flag.strip()
        if name not in nets:
            issues.append(
                f"powerFlags names net '{name}', which is not in the circuit "
                f"(nets: {_short(sorted(nets), 30)})"
            )
        elif name not in power_flags:
            power_flags.append(name)

    return ResolvedCircuit(
        name=circuit.name,
        components=components,
        nets=nets,
        power_flags=power_flags,
        issues=issues,
    )


def pin_report(component: ResolvedComponent, actual: Optional[dict] = None) -> list:
    """Pins of a component with the net each is on.

    ``actual`` maps pin number to the net the exported netlist put it on;
    without it (validation failed, nothing was rendered) the intended net is
    reported.
    """
    seen: set = set()
    rows: list = []
    for pin in component.symbol.pins:
        if pin.number in seen:
            continue
        seen.add(pin.number)
        net = (
            actual.get(pin.number)
            if actual is not None
            else component.pin_nets.get(pin.number)
        )
        rows.append(
            {
                "number": pin.number,
                "name": pin.name,
                "electricalType": pin.type,
                "net": net,
            }
        )
    return rows


__all__ = [
    "Lookup",
    "Pin",
    "ResolvedCircuit",
    "ResolvedComponent",
    "check_pads",
    "describe_pins",
    "pin_report",
    "resolve_circuit",
    "resolve_pin",
]
