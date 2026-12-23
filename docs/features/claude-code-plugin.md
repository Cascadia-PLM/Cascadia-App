# Claude Code Plugin

A plugin for [Claude Code](https://code.claude.com/docs) that connects CAD work
to Cascadia. It lives in [`claude-plugin/`](../../claude-plugin) and holds one
skill, `cascadia:cad`, which has Claude:

1. search Cascadia for parts that already exist, before designing new ones
2. fetch the STEP files of the parts to reuse, so the design fits the real
   geometry
3. show a plan of what is new, changed and reused, and wait for approval
4. create or update the parts, store the files, write the BOM and make the 3D
   viewer models, on a change order where one is needed

It works with STEP files from any CAD program, and has a section for 3D Builds,
Claude's own CAD page. It adds nothing to the server: everything goes through
the [REST API](../api/README.md).

It is separate from the [design engine](./design-engine.md), which runs a whole
design from a brief inside Cascadia. It is also separate from the
[MCP connection](./mcp.md#signing-in-from-claude), which needs no API key but
does not handle files.

## Setup

You need Node.js 22 or later, and a Cascadia server with its jobs worker
running. The worker creates the parts and converts the models.

1. In Cascadia, go to **Settings → API Keys** and create a key. Use an ordinary
   engineer account. An administrator's key can bypass branch protection.
2. Add the address and the key to `~/.claude/settings.json`:

   ```json
   {
     "env": {
       "CASCADIA_URL": "https://plm.example.com",
       "CASCADIA_API_KEY": "csc_..."
     }
   }
   ```

   The key is stored there as plain text. Don't put it in a project's
   `.claude/settings.json`, which is usually committed.

3. In Claude Code, install the plugin and restart:

   ```
   /plugin install cascadia --marketplace Cascadia-PLM/Cascadia-App
   ```

4. Ask for something like "Do we have an M5 x 16 socket head screw?" or "Check
   this assembly into the SHELF design."

3D Builds needs Claude Code to be signed in to claude.ai. With an API key or a
cloud provider, the rest of the skill works with STEP files from elsewhere.

## The check-in file

Claude writes a `cascadia.json` beside the design. It names the parts, their
files and their BOM, and Cascadia's item numbers are written into it once the
parts exist. Those numbers make the next check-in an update, so keep the file
with the design. The format is in the
[skill](../../claude-plugin/skills/cad/SKILL.md).

The script behind the skill can be run by hand, or by a build job:

```bash
node claude-plugin/skills/cad/scripts/cascadia.mjs plan cascadia.json
node claude-plugin/skills/cad/scripts/cascadia.mjs apply cascadia.json --approve CODE
```

`plan` prints a code that stands for exactly the changes it lists. `apply`
refuses if anything has changed since, in the files or in Cascadia. After a
failure, run `plan` again: it lists what is left to do.

## Change orders

Released parts, and protected designs, take changes only through a
[change order](./change-management.md). The check-in file then names one:

| To use               | Put in `cascadia.json`                              |
| -------------------- | --------------------------------------------------- |
| A new change order   | `"changeOrder": { "name": "...", "reason": "..." }` |
| One that is open now | `"changeOrder": { "itemNumber": "ECO-000001" }`     |

A new one is created as an ECO that covers the design, and its number is written
into the file. To use another type, create it in Cascadia and give its number.

The whole check-in goes on that change order's branch. The plan compares with
what is on the branch, says which revision each part replaces, and points out
parts that another open change order has too. The script checks the parts out
while it writes, and checks them in afterwards. `main` does not change.

**A person submits and approves the change order, in Cascadia.** The script has
no command for it, and the skill tells Claude not to do it by any other route.
With the default roles, a key from a `User` account can create a change order but
not submit or approve one, so the server refuses it as well. Keys of the other
editing roles can, which is one more reason to use an ordinary engineer's key.

A change order takes no more check-ins once it is submitted. After its release,
the next change needs another one.

## Limits

- **One change order for each check-in.** To split work over two, use two
  check-in files.
- **BOM lines are never removed.** Lines that Cascadia has and the design does
  not are listed for a person to deal with. If a child is on several lines and
  the total is wrong, the check-in is refused, because only a person knows which
  line to change.
- **Search covers item numbers and names**, not descriptions or materials.
- **STEP leaves out mesh shapes.** Sculpted parts and imported STL files in a 3D
  Builds design have no geometry in Cascadia.
- **Only GLB is made on conversion.** Ask Cascadia for an STL when you need one.
