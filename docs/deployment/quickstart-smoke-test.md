# Quickstart smoke test

Manual procedure for verifying the public demo flow (`docker-compose.demo.yml`)
end-to-end, on a clean Docker host with no clone of the repo.

> **The images this procedure pulls are built in this repository.**
> `publish-demo-images.yml` rebuilds the ones a push to `main` changed and pushes
> them as `:latest`. `docker-compose.demo.yml` also pins each image by digest, and
> the digest wins, so a rebuild reaches the quickstart only once the pins are
> bumped. Bump all three together, then run this procedure against them.

Run this after any change to:

- `docker-compose.demo.yml`
- `cascadia-app/Dockerfile` / `cascadia-workers-job/Dockerfile`
- the pinned converter release, `cascadia-workers-job/occt/converter-release.env`
- `scripts/seed-demo-robot-arm.ts` (or anything seed-adjacent)
- the dataset or Dockerfile in [Cascadia-PLM/Demo-Data](https://github.com/Cascadia-PLM/Demo-Data),
  which builds and publishes `cascadia-demo-data`
- the publishing workflow in the public `Cascadia-App` repo

## Setup

A clean Docker environment. Either:

- A fresh VM, or
- Your local Docker after `docker system prune -a --volumes` (warning: nukes
  all local images and volumes), or
- Run inside a container with Docker-in-Docker.

You should NOT have the Cascadia-App repo cloned on this machine. The whole
point is to verify the curl-and-go flow.

## Procedure

```bash
# 1. Fetch the compose file (verbatim from the README)
curl -O https://raw.githubusercontent.com/Cascadia-PLM/Cascadia-App/main/docker-compose.demo.yml

# 2. Bring up the stack, detached
docker compose -f docker-compose.demo.yml up -d

# 3. Watch the app boot. Expect:
#    - postgres and rabbitmq healthy within ~30s
#    - demo-data-loader exits with "demo data loaded" after ~5-10s
#    - app applies migrations, runs the minimal seed and the demo seed, then
#      starts serving
#    - first-boot total: 60-180s before HTTP responds
docker compose -f docker-compose.demo.yml logs -f app
```

When `logs -f app` shows the server is listening, time it. Total wall time
from `up -d` to ready should be under 5 minutes on a typical home connection
(image pull dominates first run).

## Acceptance checks

Open <http://localhost:3000> and log in: `admin@cascadia.local` / `Cascadia`.

1. **Programs list**: ROBOT-ARM is visible.
2. **Design list under ROBOT-ARM**: TDJ-25 is visible.
3. **BOM tree** under TDJ-25: shows the main-assembly hierarchy with at least
   the BASE / SHOULDER / ELBOW / WRIST / EE sub-assemblies.
4. **Part detail for TDJ-25-A-00000-MAIN-ASSEMBLY**:
   - 3D viewer renders the colored model (yellow accents, black housing,
     blue/silver components — NOT a uniform gray).
   - File list shows both a `.glb` pill and a `.step` pill.
   - Thumbnail PNG renders in the part header.
5. **ECO**: "Initial Release - TDJ-25 Robot Arm" exists in Released state.
6. **Convert an upload**: the only check that exercises the converter —
   everything above is served from files the dataset ships already converted
   — and the stack has exactly one, inside the jobs worker. Create a part in
   a new design (the seeded designs are released, so their parts take changes
   only through a change order), attach a STEP file of your own to it, and
   request the conversion with `POST /api/v1/files/<fileId>/convert`, using
   the file id the upload returned. Attaching a file does not convert it, and
   the UI has no button for this call. The job finishes and the part's 3D
   viewer opens the new model the right way up and filling the view — a model
   tipped onto its side, or too small to zoom into, means the converter
   release changed the frame it writes (`glb-nodes.ts` in the jobs worker).

## Idempotency check

```bash
docker compose -f docker-compose.demo.yml restart app
docker compose -f docker-compose.demo.yml logs --tail=50 app
```

Should see `[boot] journal has N applied migration(s)` and each dataset
reported `already present`; second boot should be ready within 30s.

Do not skip this step. It is the one that catches a boot which only works once:
a boot command that re-diffs the schema (`push`) passes a fresh `up` and then
loops on every restart after the demo seed has written rows.

## Reset check

```bash
docker compose -f docker-compose.demo.yml down -v
docker compose -f docker-compose.demo.yml up -d
```

Verify the second `up` re-pulls nothing (images cached) and re-seeds cleanly.
Same acceptance checks should pass.

## Failure triage

| Symptom                                                                                     | Likely cause                                                                                                                                                  |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unauthorized` on image pull                                                                | GHCR package visibility is still Private — flip to Public in org Packages settings                                                                            |
| Viewer shows gray model                                                                     | `cadMetadata.hasColors` not set — check the seed script in the published `cascadia-app` image is up to date                                                   |
| `demo-data-loader` keeps restarting                                                         | Wrong image tag, or `cascadia-demo-data` image has the wrong directory layout — should be `/demo-data/robot-arm/...`                                          |
| App healthcheck fails before serving                                                        | Bump `start_period` further (currently 180s) if the host is slow on first-boot ingest                                                                         |
| `STEP file pill` missing on a part                                                          | Expected. The published image ships GLB + thumbnails only; STEPs are build-time inputs that live in the private archive. The 3D viewer is driven by the GLB.  |
| Demo seed exits 1 with "Dataset is incomplete"                                              | The `cascadia-demo-data` image is stale or partially copied. `docker compose down -v` to drop the volume, then `up` to re-run `demo-data-loader`.             |
| App logs `Cannot find module 'drizzle-kit'`                                                 | The pinned `cascadia-app` digest predates the fix for its own boot. Bump all three Cascadia image pins to what `:latest` resolves to, together.               |
| A requested conversion stays queued and never runs                                          | The pinned `cascadia-jobs-worker` digest predates the built-in converter (`docker exec cascadia-demo-jobs-worker ls /app/occt` finds nothing). Bump the pins. |
| Demo seed reports every dataset missing on a fresh volume                                   | `demo-data-loader` copied nothing. Its command must be `cp -r`, not `cp -rn`: BusyBox's `cp -rn /demo-data/. /out/` skips the whole tree and exits 0.         |
| Demo seed exits 1 with "No Standard Parts Library dataset"                                  | The `cascadia-demo-data` image predates the Dockerfile `COPY standard-library` (Cascadia-PLM/Demo-Data#2). Pin a newer digest.                                |
| Restart loops with "Do you want to truncate … table?" / "Interactive prompts require a TTY" | The boot command runs `drizzle.mjs push`. It must run `tsx scripts/boot-migrate.ts`.                                                                          |
| App logs `[boot] REFUSING to start: this database has tables but no migration journal`      | The volume holds a database from a push-era boot. For the demo, `down -v` and `up` again; the `db:baseline` advice in the message is for real deployments.    |

## Cleanup

```bash
docker compose -f docker-compose.demo.yml down -v
rm docker-compose.demo.yml
docker image prune -a   # if you want to drop the pulled cascadia images
```
