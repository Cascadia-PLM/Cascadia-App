# Repository split — checklist

The converter package is ready to become its own repository. This document is the exact
procedure. The GitHub repository creation and the push are deliberately **not** done by the
packaging work: they need the Lead/user (organisation owner) to create the remote and approve the
first push. Nothing here is executed by the packaging session; no push, no deploy.

The resulting repository is the current `cascadia-workers-dwg/` directory as its root, so
`Dockerfile`, `docker-compose.yml`, `README.md`, `docs/`, `.github/workflows/` all become the
repository's own files. No path inside the package has to change for the split — the Dockerfile
already builds from a package-root context, and monorepo paths in the contract are explicitly
marked `monorepo`.

## 0. Preconditions

- The packaging commit is on branch `feat/native-dwg-structure` in the Cascadia-App repository
  (local, unpushed) and `git status` is clean.
- Full repository history is present locally (`git log --oneline | head` works; a shallow clone
  makes `git subtree split` refuse/truncate).
- The package itself builds and passes its smoke test (see `README.md` → Verification).

## 1. Split the folder's history into a branch

From the Cascadia-App repository root (the worktree root is fine), in bash/Git Bash:

```bash
git checkout feat/native-dwg-structure
git subtree split --prefix=cascadia-workers-dwg -b split/cascadia-workers-dwg
```

`git subtree split` replays every commit that touched the folder into a new branch with the folder
as the root. Commit hashes differ from the monorepo's (expected); authors, dates and messages are
preserved.

Inspect the result **before** creating any remote:

```bash
git log --oneline split/cascadia-workers-dwg | head -20
git ls-tree --name-only split/cascadia-workers-dwg | sort
```

The tree must contain exactly the package contents, for example:

```text
.dockerignore
.github
.gitignore
Cargo.lock
Cargo.toml
Dockerfile
LICENSE
README.md
THIRD-PARTY-NOTICES.md
build.sh
docker-compose.yml
docs
licenses
scripts
src
test.sh
```

and `git show split/cascadia-workers-dwg:README.md` must show the standalone README. If the tree
is empty or misses files, the packaging commit was not made on the branch — fix that first, do not
push.

Useful check that the working tree of the split branch is exactly the package:

```bash
git worktree add ../cascadia-dwg-converter split/cascadia-workers-dwg
cd ../cascadia-dwg-converter
git status --short          # must be clean
ls                          # Cargo.toml, Dockerfile, docker-compose.yml, README.md, ...
docker compose config       # standalone compose parses
```

## 2. Create the remote (Lead/user only)

- GitHub organisation/owner: `Cascadia-PLM` (owner of the Cascadia-App repository).
- Proposed name: `cascadia-dwg-converter` (adjust if the owner prefers).
- Create an **empty** repository: no README, no `.gitignore`, no licence template — the split
  branch already carries those. Private until the first review.
- Suggested description: `Native DWG/DXF -> GLB converter for Cascadia PLM (acadrust; AGPL-3.0-or-later)`.
- Suggested topics: `cascadia`, `dwg`, `gltf`, `rust`, `acadrust`.
- Enable branch protection on `main` (require the `build` workflow, no force pushes) once the first
  push has landed; do not enable it before, or the first push may be blocked in some org settings.
- If the image will be published from this repository, decide the registry now (see step 4).

Do **not** run `git subtree push` against a repository you have not created; it fails or creates a
branch on an unintended remote. Use the explicit remote below.

## 3. First push

```bash
git remote add dwg-converter git@github.com:Cascadia-PLM/cascadia-dwg-converter.git
git push -u dwg-converter split/cascadia-workers-dwg:main
```

Then in a fresh clone, verify the repository is self-contained:

```bash
git clone git@github.com:Cascadia-PLM/cascadia-dwg-converter.git
cd cascadia-dwg-converter
docker compose build && docker run --rm "$(docker compose images -q)" --version   # or: ./build.sh
./test.sh <some-drawing.dwg> 0.5
```

No file from the Cascadia-App monorepo may be required. The only monorepo references left in the
docs are historical/consumer references, explicitly marked.

## 4. Post-split repository setup

- **Image publishing:** `.github/workflows/build.yml` (sample, in this package) builds and smoke-tests
  the image but does not push. Add a publish job for the chosen registry
  (`cascadia/dwg-converter:<DWGCONV_VERSION>`, plus an OCI `org.opencontainers.image.source` label
  updated to the new repository URL), with `packages: write` scoped to that job only.
- **Versioning:** tag releases `v<semver>`; `DWGCONV_VERSION` is the image version and must match the
  tag (`DWGCONV_VERSION=0.1.0 docker build …` / compose). `--version` reports the crate version from
  `Cargo.toml`; keep the two in step at release time.
- **Licence inventory:** run `cargo metadata`/`cargo deny` (or `cargo license`) to generate the full
  transitive third-party inventory named as a release gate in `THIRD-PARTY-NOTICES.md`; commit the
  generated file (or attach it to the release) before making the repository public.
- **CLAs/contributing:** the monorepo's `CLA.md`, `CODE_OF_CONDUCT.md` and `CONTRIBUTING.md` are not
  part of this package; copy the organisation's current versions if the split repository accepts
  contributions.
- **Docs:** delete the monorepo pointer stub at `docs/development/native-dwg-node-contract.md` after
  the split repository is the source of truth, and update the `org.opencontainers.image.source` label
  in the Dockerfile to the new repository URL.

## 5. Switch the Cascadia-App consumer

Follow [`consumer-integration.md`](consumer-integration.md) §5. Short form:

1. Pin the published image tag + digest in the monorepo.
2. Replace `cascadia-workers-job/Dockerfile` stage 4b (`FROM rust:1.90-alpine … cargo build …`) with
   `FROM <registry>/cascadia/dwg-converter:<pinned> AS dwg-converter` and keep
   `COPY --from=dwg-converter /usr/local/bin/cascadia-dwg-converter /app/dwg-converter` plus
   `ENV DWG_CONVERTER_PATH=/app/dwg-converter`.
3. Run the §6 acceptance checks (10271 `47 / 34 / 13 / 7560 / 47`, 10272 depth-1 16/16 handles, a
   real worker job with the part tree) before removing the source-build stage.
4. Remove `cascadia-workers-dwg/` from the monorepo in a follow-up commit once the consumer builds
   from the published image and the deployment record has the new image digest.

Rollback: the monorepo branch that still builds from source is the rollback path until the published
image is verified; keep it until one release cycle has passed.

## Checklist

- [ ] packaging commit on `feat/native-dwg-structure`, working tree clean, image + smoke test green
- [ ] `git subtree split --prefix=cascadia-workers-dwg -b split/cascadia-workers-dwg`
- [ ] split tree inspected (`ls-tree`, README/compose/build present), worktree build green
- [ ] empty GitHub repository created by Lead/user (private, no template files)
- [ ] `git remote add dwg-converter …` and `git push … split/cascadia-workers-dwg:main`
- [ ] fresh clone: `docker compose build` + `./test.sh <drawing>` green without the monorepo
- [ ] release tag `v<semver>`, `DWGCONV_VERSION` set, image pushed and pinned by digest
- [ ] generated transitive licence inventory committed/attached
- [ ] monorepo consumer switched to the published binary; source-build stage removed
- [ ] monorepo pointer stub removed; deployment record updated with the new image digest

## Vendored dependency

acadrust 0.6.9 is vendored under endor/acadrust/ (MPL-2.0, upstream LICENSE/NOTICE kept)
and patched in src/render/tess.rs; either copy endor/ into the split repository or
replace it with a fork/published crate at 0.1.1+. Cargo.toml's [patch.crates-io] and the
Dockerfiles' COPY vendor lines are the only integration points.

