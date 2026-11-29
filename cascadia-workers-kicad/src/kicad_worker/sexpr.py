# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Cascadia PLM LLC

"""A small S-expression reader and writer for KiCad files.

KiCad's formats distinguish a quoted string from a bare token (``"R"`` is a
value, ``R`` would be a keyword), so quoted atoms are kept as :class:`QStr`
and written back quoted. Everything else is a plain ``str``; a list is a
Python ``list``.
"""

from __future__ import annotations

import re
from typing import Iterator, Optional, Union

Node = Union[str, list]

_TOKEN = re.compile(r'"(?:[^"\\]|\\.)*"|\(|\)|[^\s()"]+')
_UNESCAPE = re.compile(r"\\(.)")
_ESCAPES = {"n": "\n", "r": "\r", "t": "\t"}


class QStr(str):
    """A quoted string atom."""

    __slots__ = ()


def _unescape(raw: str) -> str:
    if "\\" not in raw:
        return raw
    return _UNESCAPE.sub(lambda m: _ESCAPES.get(m.group(1), m.group(1)), raw)


def parse(text: str) -> Node:
    """Parse the first complete expression in ``text``."""
    stack: list[list] = []
    current: Optional[list] = None
    for match in _TOKEN.finditer(text):
        token = match.group(0)
        if token == "(":
            new: list = []
            if current is not None:
                current.append(new)
                stack.append(current)
            current = new
        elif token == ")":
            if current is None:
                raise ValueError("unbalanced ')'")
            if not stack:
                return current
            current = stack.pop()
        elif token[0] == '"':
            if current is None:
                return QStr(_unescape(token[1:-1]))
            current.append(QStr(_unescape(token[1:-1])))
        else:
            if current is None:
                return token
            current.append(token)
    raise ValueError("unterminated expression")


def quote(value: str) -> str:
    """Quote ``value`` the way KiCad writes strings."""
    escaped = (
        value.replace("\\", "\\\\")
        .replace('"', '\\"')
        .replace("\n", "\\n")
        .replace("\r", "")
    )
    return f'"{escaped}"'


def dump(node: Node) -> str:
    """Serialise a node on one line. KiCad's reader is whitespace-agnostic."""
    if isinstance(node, list):
        return "(" + " ".join(dump(child) for child in node) + ")"
    if isinstance(node, QStr):
        return quote(node)
    return node


def children(node: list, head: str) -> Iterator[list]:
    """Direct child lists whose first atom is ``head``."""
    for child in node:
        if isinstance(child, list) and child and child[0] == head:
            yield child


def child(node: list, head: str) -> Optional[list]:
    for found in children(node, head):
        return found
    return None


def fmt(value: float) -> str:
    """A coordinate as KiCad writes it: no exponent, no trailing zeros."""
    text = f"{value:.4f}".rstrip("0").rstrip(".")
    return "0" if text in ("", "-0") else text
