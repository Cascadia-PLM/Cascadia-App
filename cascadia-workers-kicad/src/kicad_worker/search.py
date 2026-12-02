# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""Word-based ranking over library entries. Pure: no KiCad, no database.

An entry is anything with ``lib_id``, ``lib``, ``name``, ``description`` and
``keywords``. Where a query word hits decides the score (the name beats the
keywords, which beat the description). Entries matching every word come
first; when none does, the entries matching the most words are returned
instead, so a query with one wrong word still finds something.
"""

from __future__ import annotations

import difflib
import re
from typing import Iterable, Sequence

_WORD = re.compile(r"[a-z0-9.+]+")
_SPLIT = re.compile(r"[\s,;]+")
_ALNUM_BOUNDARY = re.compile(r"(?<=[A-Za-z])(?=[0-9])|(?<=[0-9])(?=[A-Za-z])")


class Entry:
    """One searchable library entry, with its lower-cased views precomputed."""

    __slots__ = (
        "lib_id",
        "lib",
        "name",
        "description",
        "keywords",
        "_name",
        "_lib",
        "_name_words",
        "_lib_words",
        "_kw_words",
        "_desc_words",
        "_desc",
    )

    def __init__(
        self, lib_id: str, lib: str, name: str, description: str = "", keywords: str = ""
    ) -> None:
        self.lib_id = lib_id
        self.lib = lib
        self.name = name
        self.description = description
        self.keywords = keywords
        self._name = name.lower()
        self._lib = lib.lower()
        self._name_words = frozenset(
            _WORD.findall(self._name.replace("_", " ").replace("-", " "))
        )
        self._lib_words = frozenset(_WORD.findall(self._lib.replace("_", " ")))
        self._kw_words = frozenset(_WORD.findall(keywords.lower()))
        self._desc = description.lower()
        self._desc_words = frozenset(_WORD.findall(self._desc))

    def __repr__(self) -> str:
        return f"Entry({self.lib_id!r})"


def tokenize(query: str) -> list[str]:
    """Query words, lower-cased. ``Device:R`` contributes both halves."""
    tokens: list[str] = []
    for part in _SPLIT.split(query.strip().lower()):
        for piece in part.split(":"):
            if piece and piece not in tokens:
                tokens.append(piece)
    return tokens


def _token_score(token: str, entry: Entry) -> float:
    if token == entry._name:
        return 100.0
    if token in entry._name_words:
        return 55.0
    if entry._name.startswith(token):
        return 50.0
    if token in entry._kw_words:
        return 35.0
    if token in entry._name:
        return 30.0
    if token == entry._lib or token in entry._lib_words:
        return 22.0
    if token in entry._desc_words:
        return 20.0
    if token in entry._lib:
        return 12.0
    if any(word.startswith(token) for word in entry._kw_words):
        return 10.0
    if any(word.startswith(token) for word in entry._desc_words):
        return 8.0
    if len(token) >= 3 and token in entry._desc:
        return 4.0
    return 0.0


def score(tokens: Sequence[str], entry: Entry, query: str = "") -> tuple[int, float]:
    """``(words matched, score)`` — compared lexicographically by :func:`rank`."""
    matched = 0
    total = 0.0
    for token in tokens:
        value = _token_score(token, entry)
        if value > 0:
            matched += 1
            total += value
    if query and query.strip().lower() == entry.lib_id.lower():
        total += 1000.0
    # Among equals the plainest part wins: `R` before `R_Pack04_Split`.
    total -= min(len(entry.name), 60) * 0.05
    return matched, total


def rank(entries: Iterable[Entry], query: str, limit: int = 10) -> list[Entry]:
    tokens = tokenize(query)
    if not tokens:
        return []
    scored: list[tuple[int, float, str, Entry]] = []
    for entry in entries:
        matched, total = score(tokens, entry, query)
        if matched:
            scored.append((matched, total, entry.lib_id, entry))
    if not scored:
        return []
    best = max(item[0] for item in scored)
    scored = [item for item in scored if item[0] == best]
    scored.sort(key=lambda item: (-item[1], item[2]))
    return [item[3] for item in scored[:limit]]


def closest(entries: Sequence[Entry], lib_id: str, limit: int = 3) -> list[str]:
    """The library ids most likely meant by a ``lib_id`` that does not exist."""
    lib, _, name = lib_id.partition(":")
    if not name:
        lib, name = "", lib_id
    found: list[str] = []

    def add(candidates: Iterable[str]) -> None:
        for candidate in candidates:
            if candidate not in found:
                found.append(candidate)

    same_lib = [e for e in entries if e.lib.lower() == lib.lower()] if lib else []
    if same_lib:
        by_name = {e.name: e.lib_id for e in same_lib}
        add(
            by_name[n]
            for n in difflib.get_close_matches(name, list(by_name), n=limit, cutoff=0.6)
        )
    words = name.replace("_", " ").replace("-", " ")
    # `LGA8` is how a model writes what the library calls `LGA-8`: also try
    # the name with letters and digits pulled apart.
    split = _ALNUM_BOUNDARY.sub(" ", words)
    if split != words:
        words = f"{words} {split}"
    if len(found) < limit and same_lib:
        add(e.lib_id for e in rank(same_lib, words, limit))
    if len(found) < limit:
        add(e.lib_id for e in entries if e.name.lower() == name.lower())
    if len(found) < limit:
        add(e.lib_id for e in rank(entries, words, limit))
    return found[:limit]
