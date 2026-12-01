# MNCU_Cleaner — Human Validation & Entity Matching (Fabric app)

The **Human Validation & Entity Matching V7** Power App, rebuilt as a code-first
[Rayfin](https://rayfin.ai) app that you publish to **Fabric Apps**.
It works on the same `gold` tables and views in the `MNCU_Operational_Hub` SQL database,
so the pipeline notebook needs no changes.

| Page | What it does | Writes to |
|---|---|---|
| **Review queue** | Filter and work the matching queue: pick option 1 (proposed), 2 (runner-up), 3 (master pick) or a new entity, confirm parent / industry / client type, comment, approve or reject. Agent findings pop-up, word-by-word name comparison, audit log with undo. | `gold.review_decisions` (+ `gold.dim_client_attributes` when you add a list value) |
| **Parent rollup** | Multi-select entities and give them a new parent. Prompts for the other entities that share the old parent (move / keep / remove). Override log with undo per entity or per batch. | `gold.parent_overrides` |
| **Name remap** | Move raw names to another (or new) clean name. Remap log with undo. | `gold.name_overrides` |

Reads come from `vw_review_queue`, `vw_entities`, `vw_parents`, `vw_review_stats`, `vw_master_remapped` and `dim_client_attributes`.
Big lists are paged from SQL (200–300 rows at a time with **Load more**), nothing is loaded in bulk.

## Project layout

```
rayfin/
  rayfin.yml                 # Fabric app config: Fabric SSO, static hosting, (connector added in step 3)
  connectors/mncu/           # one entity class per gold table/view + schema.ts
src/
  services/rayfinClient.ts   # RayfinClient with the "mncu" connector
  lib/data.ts                # every query and write (the only file that talks to SQL)
  lib/logic.ts               # agent-note parsing, name comparison, labels (ported formulas)
  screens/                   # ReviewQueue, ParentRollup, NameRemap
docs/powerapps-source/       # the original .msapp and its YAML, for reference
```

## Before you start

- Node.js **22.13 or later** and VS Code.
- A Fabric workspace with capacity, where you are **Contributor** or **Admin**, and the Fabric Apps
  (preview) workload enabled by your tenant admin.
- Read/write access to the `MNCU_Operational_Hub` SQL database (the same access the Power App used).

## Setup and publish (run in the VS Code terminal)

### 1. Get the code and install

```bash
git clone https://github.com/glax56/MNCU_Cleaner.git
cd MNCU_Cleaner
git checkout rayfin-app        # until this branch is merged
npm install
```

All `@microsoft/rayfin-*` packages are pinned to the same version (2.0.0). If `npm install` reports a
newer matched set, keep them all on one identical version.

### 2. Sign in to Fabric

```bash
npx rayfin login
```

### 3. Connect the MNCU SQL database

Find the workspace ID and the SQL database item ID (both are in the database's Fabric URL:
`.../groups/<workspace-id>/sqldatabases/<item-id>`). The Power App's connection points at
`MNCU_Operational_Hub-da7f48e9-1f94-449f-addb-bebddc4d571c`, so the item ID is most likely
`da7f48e9-1f94-449f-addb-bebddc4d571c`. To confirm:

```bash
npx rayfin connector search "MNCU_Operational_Hub" --workspace-id <workspace-id> --type fabric-sqldatabase
```

Add the connector, named exactly `mncu`:

```bash
npx rayfin connector add --type fabric-sqldatabase --workspace-id <workspace-id> --item-id <item-id> --name mncu --operations read,create,update
```

Then:

1. Run the `npm install ...` line the CLI prints, if any.
2. In `rayfin/rayfin.yml`, on the new `mncu` entry, set:
   ```yaml
       auth:
         type: delegated
   ```
   so each save is made as the signed-in reviewer, like the Power App. (Use `application` instead
   only if you want the app's own identity to do the writes; then grant that identity access to the
   database.)
3. If the CLI rewrote `rayfin/connectors/mncu/schema.ts`, restore it: `git checkout rayfin/connectors/mncu/schema.ts`.
   The hand-written entity files are kept; the CLI only adds `metadata.json` next to them.
4. Open `rayfin/connectors/mncu/metadata.json` and spot-check the entity files against it, especially
   which columns are nullable and which are identity columns (`decision_id`, `override_id`).
   Fix the entity file, never the generated metadata.
5. Check the connector works:
   ```bash
   npx rayfin connector inspect --name mncu --entity ReviewStats --rows 1
   npx rayfin connector inspect --name mncu --entity ReviewQueue --rows 3
   ```

### 4. Publish to Fabric

```bash
npx rayfin up --workspace <workspace name>
npx rayfin up status
```

`rayfin up` builds the frontend (`npm run build`), deploys the connector and static hosting, and
creates the Fabric app item in the workspace. The first run asks you to confirm the settings.
Open the app from the Fabric portal; inside the portal you are signed in automatically.

To redeploy after changes, run `npx rayfin up` again (or `npx rayfin up staticapp deploy` for
front-end-only changes).

### 5. Run locally (optional)

```bash
npx rayfin env --framework vite   # writes VITE_RAYFIN_API_URL, publishable key, workspace/item IDs
npm run dev                       # http://localhost:5173, talks to the deployed Fabric backend
```

See `.env.example` for the variables.

### 6. Share it

Share the Fabric app item with reviewers from the Fabric portal. With delegated auth, each reviewer
also needs read/write on the `gold` tables listed above (as with the Power App).

## How it maps to the Power App

- All `Patch` calls became `create` / `update` calls in `src/lib/data.ts`. Each still writes one
  row per decision / override / remap, with `is_active`, `*_by` and `*_at`, so undo and the
  notebook behave exactly as before.
- `User().Email` is the signed-in Fabric user's email.
- The queue search keeps the same rules: starts-with on the raw or proposed name, `>85` / `<85` on the
  score, and a bare number such as `78` finds scores from 78% to 79%.
- **Agent flag** filter: the Power App used "reason does not start with token or margin". The SQL
  filter here lists the agent reason codes instead (`rejected_no_replacement`, `parent_conflict`,
  `agent_uncertain`, `new_company_candidate`). Add new codes to `AGENT_REASON_PREFIXES` in
  `src/lib/logic.ts`.
- Previous / Next and "go to the next record after saving" work over the rows loaded in the list,
  like `galReviewQueue.AllItems`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Red banner "Could not reach the MNCU database" | Step 3 not done, connector name isn't `mncu`, or you lack access to the database. Try `npx rayfin connector inspect --name mncu --entity ReviewStats --rows 1`. |
| Errors mentioning a filter operator (e.g. `startsWith`, `isNull`, `or`) | Your Rayfin version names it differently. All filters are built by the helpers at the top of `src/lib/data.ts`; change them there. |
| `rayfin up` says the Data service must be enabled | Set `services.data.enabled: true` and add `dialect: mssql` in `rayfin/rayfin.yml`. |
| A save fails on a column | Compare that entity file in `rayfin/connectors/mncu/` with `metadata.json` (nullability, identity columns, types). |
| Sign-in popup doesn't appear | Allow pop-ups for the app, or open it from the Fabric portal (embedded sign-in). |

## Notes

- Rayfin and Fabric Apps are in preview; CLI flags and SDK names can change between versions.
- The original Power App (`.msapp`) and its screen YAML are in `docs/powerapps-source/` for reference.
