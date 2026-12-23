# Cascadia PLM Licensing

> **TL;DR:** Cascadia is open source under AGPL-3.0 — all of it, unlimited users,
> self-hosted, no artificial limits. There is no separate paid edition and no feature
> held back from this repository. Cascadia is dual-licensed: use it under the AGPL, or
> purchase a commercial license to the same code if the AGPL doesn't work for your
> organization.

## The model

Everything in this repository is free software under the
[GNU Affero General Public License v3.0 or later](./LICENSE), including:

- Parts, documents, requirements, tasks, and work instructions
- Multi-level BOM management and where-used queries
- Change management — the full ECO-as-Branch workflow
- Git-style versioning: branches, commits, merges, baselines
- Workflow engine, lifecycles, and revision schemes
- File vault with check-in/check-out (local, S3-compatible or Azure Blob storage)
- RBAC, programs, and design hierarchy
- Enterprise search, reporting, import/export
- The REST and SysML v2 APIs
- The in-browser 3D viewer and CAD conversion service
- The AI chat assistant (bring your own API key)
- The Collaborative Design Engine (AI-assisted requirements → BOM → CAD generation),
  and the CAD generation workers it drives

Unlimited users. No feature meters. Self-host it in production without ever talking to us.
New capabilities land here, under the same license.

## Dual licensing

The open-source code is offered under the AGPL-3.0. The AGPL's network-use clause
requires that if you run a modified version as a network service, you make your
modified source available to the users of that service.

If the AGPL is incompatible with your organization's policies (common in defense and
other regulated industries), a **commercial license** to the same code is available —
no copyleft obligations on Cascadia's own code. Support agreements, SLAs and hosting are
available as well.

A commercial license covers the code Cascadia PLM LLC owns. It does not relicense the
third-party components Cascadia ships with, some of which are themselves copyleft. Under a
commercial agreement each of those is either provided under its own upstream license, with
the notices and source that license requires, or left out of what we deliver to you. The
agreement says which. See [Third-party components](#third-party-components).

Contact: **kai@cascadiaplm.com**

## Third-party components

The AGPL and the commercial license both cover Cascadia's own code. The software
Cascadia is built on and ships alongside keeps its own license, and neither of
ours changes it.

- **npm dependencies.** Every package that reaches a published image is checked
  by `npm run license:thirdparty`, which fails on a license that is incompatible
  with either of ours or that is missing altogether. `npm run notices` generates
  the attribution file for them.
- **Worker images.** Each Python worker image carries a `THIRD-PARTY-NOTICES`
  file at `/app/THIRD-PARTY-NOTICES` naming what it redistributes; the same file
  sits beside that worker's `Dockerfile` in this repository. Images built from a
  conda environment also carry the upstream license texts under `/app/licenses`.

Some of those components are copyleft. The one most deployments run is
[Open CASCADE Technology](https://github.com/Open-Cascade-SAS/OCCT), the geometry
kernel behind CAD conversion, licensed under LGPL-2.1 with the Open CASCADE
exception. Others are named in the notices of the worker that uses them.

What that means in practice:

- **They stay under their own licenses for everyone, commercial licensees
  included.** A commercial license removes the AGPL's obligations from
  Cascadia's code. It cannot, and does not, relicense someone else's.
- **A commercial agreement settles each copyleft component one of two ways.**
  Either we provide it to you under its upstream license, with the license
  text, notices and source that license calls for, or we leave it out of the
  version we deliver and the feature that depends on it is not included. Which
  applies to which component is written into the agreement. We do not offer
  upstream copyleft code on any other terms, because they are not ours to set.
- **They are separate, replaceable components.** Each is installed or loaded at
  run time as its upstream publishes it, not compiled into Cascadia's code, and
  you may substitute your own build.
- **Their source is available.** Each notice gives the upstream location, and
  you can request the corresponding source for any copyleft component we
  distribute by writing to **info@cascadiaplm.com**.

## Contributions

External contributions require signing our [Contributor License Agreement](./CLA.md).
The CLA licenses your contribution to the project in a way that keeps dual licensing
possible; you retain ownership of your work. Signing happens automatically via a bot
comment on your first pull request.

## A note on history

Cascadia launched (April 2026) with all features, including AI features, in the AGPL
repository. For part of 2026 the Collaborative Design Engine and some enterprise
modules were developed in a separate commercial edition. In November 2026 that edition
was retired: the Design Engine returned to this repository under the AGPL, together
with the two CAD workers it drives, and there is no longer a separate commercial
codebase. Previously published AGPL versions of all code remain available under the
AGPL in the repository history, as that license is irrevocable for what was already
released.

---

_This document describes our licensing policy in plain language; it is not legal advice
and does not modify the terms of the [LICENSE](./LICENSE) or any commercial agreement._
