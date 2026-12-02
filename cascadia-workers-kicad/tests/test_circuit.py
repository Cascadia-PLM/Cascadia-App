# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Circuit validation and pin resolution.

What these pin is the contract with the model that wrote the circuit: a wrong
circuit is never silently "fixed" into a different one, and every issue names
enough (the component, the pin, the alternatives) to be corrected from the
text alone.
"""

from __future__ import annotations

from kicad_worker.circuit import check_pads, pin_report, resolve_circuit, resolve_pin
from kicad_worker.models import Circuit

from .fakes import MODULE, REGULATOR, SENSOR, FakeLibrary

R = "Resistor_SMD:R_0603_1608Metric"


def circuit(components, nets=(), **extra) -> Circuit:
    return Circuit(
        name="t",
        components=[
            {"ref": ref, "value": "v", "symbol": symbol, "footprint": footprint}
            for ref, symbol, footprint in components
        ],
        nets=[
            {"name": name, "connections": [{"ref": r, "pin": p} for r, p in conns]}
            for name, conns in nets
        ],
        **extra,
    )


def resolve(*args, **kwargs):
    return resolve_circuit(circuit(*args, **kwargs), FakeLibrary())


def issue_with(resolved, *fragments: str) -> str:
    for issue in resolved.issues:
        if all(fragment in issue for fragment in fragments):
            return issue
    raise AssertionError(f"no issue containing {fragments}: {resolved.issues}")


# -- pin resolution ----------------------------------------------------------


def test_a_pin_number_resolves_to_itself():
    assert resolve_pin(REGULATOR, "3") == (["3"], None)


def test_a_pin_name_resolves_to_its_number():
    assert resolve_pin(REGULATOR, "VO") == (["2"], None)


def test_a_number_wins_over_a_name():
    # MODULE has a pin *numbered* 2 (VDD) and pin 24 *named* IO2.
    assert resolve_pin(MODULE, "2") == (["2"], None)
    assert resolve_pin(MODULE, "IO2") == (["24"], None)


def test_names_match_case_insensitively_and_by_slash_alternative():
    assert resolve_pin(REGULATOR, "vo") == (["2"], None)
    assert resolve_pin(MODULE, "IO1") == (["35"], None)
    assert resolve_pin(MODULE, "TXD0") == (["35"], None)


def test_stacked_pins_sharing_a_name_resolve_to_all_of_them():
    numbers, error = resolve_pin(MODULE, "GND")
    assert error is None
    assert sorted(numbers) == ["1", "15", "38"]


def test_a_name_on_pins_in_different_places_is_ambiguous():
    numbers, error = resolve_pin(SENSOR, "GND")
    assert numbers == []
    assert error is not None and "ambiguous" in error
    assert "1, 7" in error


def test_an_unknown_pin_lists_the_symbols_pins():
    numbers, error = resolve_pin(REGULATOR, "VOUT")
    assert numbers == []
    assert error is not None
    for expected in ("3(VI)", "1(GND)", "2(VO)"):
        assert expected in error


# -- whole-circuit validation ------------------------------------------------


def test_a_valid_circuit_resolves_names_to_numbers():
    resolved = resolve(
        [("U1", "Regulator_Linear:AMS1117-3.3", "Package_TO_SOT_SMD:SOT-223-3_TabPin2"), ("R1", "Device:R", R)],
        [("VIN", [("U1", "VI"), ("R1", "1")]), ("GND", [("U1", "GND"), ("R1", "2")])],
    )
    assert resolved.ok, resolved.issues
    assert resolved.component("U1").pin_nets == {"3": "VIN", "1": "GND"}
    assert resolved.nets["VIN"] == [("U1", "3"), ("R1", "1")]


def test_unknown_symbol_names_the_closest_matches():
    resolved = resolve([("U1", "Regulator_Linear:AMS1117-3V3", "Package_TO_SOT_SMD:SOT-223-3_TabPin2")])
    issue = issue_with(resolved, "U1", "unknown symbol")
    assert "Regulator_Linear:AMS1117-3.3" in issue


def test_unknown_footprint_names_the_closest_matches():
    resolved = resolve([("R1", "Device:R", "Resistor_SMD:R_0603")])
    issue = issue_with(resolved, "R1", "unknown footprint")
    assert "Resistor_SMD:R_0603_1608Metric" in issue


def test_duplicate_refs_are_rejected():
    resolved = resolve([("R1", "Device:R", R), ("R1", "Device:R", R)])
    issue_with(resolved, "duplicate ref 'R1'")


def test_a_pin_in_two_nets_is_rejected_and_names_both():
    resolved = resolve(
        [("R1", "Device:R", R), ("R2", "Device:R", R)],
        [("A", [("R1", "1"), ("R2", "1")]), ("B", [("R1", "1"), ("R2", "2")])],
    )
    issue_with(resolved, "R1 pin 1", "'A'", "'B'")


def test_the_same_pin_twice_in_one_net_is_not_an_error():
    resolved = resolve(
        [("R1", "Device:R", R), ("R2", "Device:R", R)],
        [("A", [("R1", "1"), ("R1", "1"), ("R2", "1")])],
    )
    assert resolved.ok, resolved.issues
    assert resolved.nets["A"] == [("R1", "1"), ("R2", "1")]


def test_a_connection_to_a_missing_component_is_reported():
    resolved = resolve([("R1", "Device:R", R)], [("A", [("R1", "1"), ("R9", "1")])])
    issue_with(resolved, "net 'A'", "no component 'R9'")


def test_an_unknown_pin_in_a_net_is_reported_with_the_pin_list():
    resolved = resolve(
        [("U1", "Regulator_Linear:AMS1117-3.3", "Package_TO_SOT_SMD:SOT-223-3_TabPin2")],
        [("A", [("U1", "ADJ")])],
    )
    issue_with(resolved, "net 'A'", "U1", "no pin 'ADJ'", "2(VO)")


def test_a_component_that_failed_does_not_also_fail_each_of_its_connections():
    resolved = resolve(
        [("U1", "Nope:Nothing", R), ("R1", "Device:R", R)],
        [("A", [("U1", "1"), ("R1", "1")])],
    )
    assert len([i for i in resolved.issues if "U1" in i]) == 1


def test_no_connect_that_is_also_wired_is_rejected():
    resolved = resolve(
        [("R1", "Device:R", R), ("R2", "Device:R", R)],
        [("A", [("R1", "1"), ("R2", "1")])],
        noConnects=[{"ref": "R1", "pin": "1"}],
    )
    issue_with(resolved, "R1 pin 1", "noConnects", "'A'")


def test_power_flag_must_name_a_net_in_the_circuit():
    resolved = resolve([("R1", "Device:R", R)], [("A", [("R1", "1")])], powerFlags=["A", "VIN"])
    issue_with(resolved, "powerFlags", "'VIN'")
    assert resolved.power_flags == ["A"]


def test_a_power_symbol_is_not_a_component():
    resolved = resolve([("FLG1", "power:PWR_FLAG", R)])
    issue_with(resolved, "FLG1", "power symbol")


def test_stacked_hidden_pins_inherit_the_visible_pins_net():
    """The board's pads must agree with the schematic, where they are one node."""
    resolved = resolve(
        [("U1", "RF_Module:MOD", "RF_Module:MOD"), ("R1", "Device:R", R)],
        [("GND", [("U1", "1"), ("R1", "2")])],
    )
    assert resolved.ok, resolved.issues
    nets = resolved.component("U1").pin_nets
    assert nets["1"] == nets["15"] == nets["38"] == "GND"
    assert ("U1", "15") in resolved.nets["GND"]


# -- footprint against symbol ------------------------------------------------


def lib_footprint(lib_id):
    return FakeLibrary().get_footprint(lib_id)


def test_matching_pad_numbers_pass_even_when_a_pad_repeats():
    # The index stores *distinct* pad numbers, so a SOT-223 tab is not a 4th pad.
    assert check_pads("U1", REGULATOR, lib_footprint("Package_TO_SOT_SMD:SOT-223-3_TabPin2")) == []


def test_a_footprint_with_too_few_pads_names_the_missing_pins():
    issues = check_pads("U1", MODULE, lib_footprint("Package_TO_SOT_SMD:SOT-23"))
    assert len(issues) == 1
    assert "no pad for pin(s)" in issues[0] and "15" in issues[0]


def test_a_footprint_with_extra_numbered_pads_is_rejected():
    issues = check_pads("U1", REGULATOR, lib_footprint("Package_TO_SOT_SMD:SOT-23-5"))
    assert len(issues) == 1
    assert "5 pads" in issues[0] and "3 pins" in issues[0]
    assert "SOT?223*TabPin2*" in issues[0]  # the symbol's own filter, as the way out


def test_extra_mounting_and_shield_tabs_are_allowed():
    from .fakes import RESISTOR

    assert check_pads("J1", RESISTOR, lib_footprint("Connector:Shielded_2pin")) == []


# -- report ------------------------------------------------------------------


def test_pin_report_prefers_the_netlist_over_the_intent():
    resolved = resolve(
        [("U1", "Regulator_Linear:AMS1117-3.3", "Package_TO_SOT_SMD:SOT-223-3_TabPin2"), ("R1", "Device:R", R)],
        [("VIN", [("U1", "VI"), ("R1", "1")])],
    )
    component = resolved.component("U1")
    intended = {row["number"]: row["net"] for row in pin_report(component)}
    assert intended == {"3": "VIN", "1": None, "2": None}
    actual = {row["number"]: row["net"] for row in pin_report(component, {"3": "VIN", "2": "X"})}
    assert actual == {"3": "VIN", "1": None, "2": "X"}
