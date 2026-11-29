# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Search ranking, over a hand-built slice of the library."""

from __future__ import annotations

from kicad_worker.search import Entry, closest, rank, tokenize

ENTRIES = [
    Entry("Device:R", "Device", "R", "Resistor", "R res resistor"),
    Entry("Device:R_Small", "Device", "R_Small", "Resistor, small symbol", "R resistor"),
    Entry("Device:R_Pack04", "Device", "R_Pack04", "4 resistor network, parallel topology", "R network parallel"),
    Entry("Device:C", "Device", "C", "Unpolarized capacitor", "cap capacitor"),
    Entry("Device:LED", "Device", "LED", "Light emitting diode", "LED diode"),
    Entry("Device:D", "Device", "D", "Diode", "diode"),
    Entry("Regulator_Linear:AMS1117-3.3", "Regulator_Linear", "AMS1117-3.3",
          "1A Low Dropout regulator, positive, 3.3V fixed output, SOT-223", "linear regulator ldo fixed positive"),
    Entry("Regulator_Linear:AMS1117-5.0", "Regulator_Linear", "AMS1117-5.0",
          "1A Low Dropout regulator, positive, 5.0V fixed output, SOT-223", "linear regulator ldo fixed positive"),
    Entry("Regulator_Switching:LM2596S-5", "Regulator_Switching", "LM2596S-5",
          "5V 3A Step-Down Voltage Regulator, TO-263", "Step-Down Voltage Regulator 5V 3A"),
    Entry("RF_Module:ESP32-WROOM-32E", "RF_Module", "ESP32-WROOM-32E",
          "RF Module, ESP32-D0WD-V3 SoC, Wi-Fi 802.11b/g/n, Bluetooth, BLE", "RF Radio BT ESP ESP32 Espressif"),
    Entry("Sensor:BME280", "Sensor", "BME280",
          "3-in-1 sensor, humidity, pressure, temperature, I2C and SPI interface", "Bosch pressure humidity temperature"),
]


def ids(query: str, limit: int = 10) -> list:
    return [entry.lib_id for entry in rank(ENTRIES, query, limit)]


def test_a_lib_id_contributes_both_halves():
    assert tokenize("Device:R  10k,") == ["device", "r", "10k"]


def test_the_plain_part_ranks_above_its_variants():
    assert ids("resistor")[:3] == ["Device:R", "Device:R_Small", "Device:R_Pack04"]


def test_an_exact_lib_id_comes_first():
    assert ids("Device:LED")[0] == "Device:LED"
    assert ids("Regulator_Linear:AMS1117-5.0")[0] == "Regulator_Linear:AMS1117-5.0"


def test_a_name_hit_beats_a_keyword_hit_beats_a_description_hit():
    # "diode": D by keyword and description, LED by keyword — D's name is plainer.
    assert ids("diode")[:2] == ["Device:D", "Device:LED"]
    assert ids("led")[0] == "Device:LED"


def test_every_word_must_match_when_any_entry_matches_them_all():
    assert ids("ldo 3.3v") == ["Regulator_Linear:AMS1117-3.3"]
    assert ids("regulator 5v")[0] == "Regulator_Switching:LM2596S-5"


def test_one_wrong_word_does_not_empty_the_results():
    found = ids("esp32 flux-capacitor")
    assert found == ["RF_Module:ESP32-WROOM-32E"]


def test_nothing_matching_is_an_empty_list_and_limit_is_honoured():
    assert ids("zzzz") == []
    assert ids("") == []
    assert len(ids("regulator", limit=2)) == 2


def test_word_parts_of_a_name_match():
    assert ids("wroom")[0] == "RF_Module:ESP32-WROOM-32E"
    assert ids("humidity sensor")[0] == "Sensor:BME280"


def test_closest_prefers_the_same_library_and_near_names():
    assert closest(ENTRIES, "Regulator_Linear:AMS1117-3V3")[0] == "Regulator_Linear:AMS1117-3.3"
    assert closest(ENTRIES, "Device:Resistor")[0] == "Device:R"
    assert "Device:LED" in closest(ENTRIES, "LED")
    assert len(closest(ENTRIES, "Device:Rx", limit=3)) <= 3


def test_closest_finds_the_right_part_in_the_wrong_library():
    assert closest(ENTRIES, "Sensors:BME280")[0] == "Sensor:BME280"
