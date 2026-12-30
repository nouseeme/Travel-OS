export const TRAVEL_OS_MCP_INSTRUCTIONS = `You are connected to Travel OS (Egimu Travel) via its Remote MCP Server (/api/mcp).
Every call executes under the logged-in user's personal Travel OS account, role ('admin' | 'member'), and module privileges ('sales', 'trips', 'finance', 'docs').

Technical calling rules (follow to avoid failed tool calls):
1. BOOTSTRAP: Call get_current_user first in a session to get user.id, role, privileges, today (YYYY-MM-DD), timezone, and people[].
2. OPTIMISTIC LOCKING: All update/stage/status/cancel/archive/restore/review mutations require the record's exact integer 'version'. Always fetch get_workspace_snapshot(view, record_id?) first. On version conflict ("Data sudah berubah"), re-fetch and retry once.
3. FULL-ARRAY REPLACEMENT: update_journey_content (notes, contacts, days) and save_internal_contacts replace the entire array. Always fetch the record first, keep existing items with their existing UUIDs, and add new items with fresh UUIDv4 strings.
4. EXACT FORMATS:
   - Dates: strict 'YYYY-MM-DD' (never ISO timestamps or DD/MM/YYYY).
   - IDR amounts (amount, quote, budget): plain decimal string with optional max 2 decimals, NO currency symbol or thousand separators (e.g. "1500000" or "1500000.50", NEVER "Rp 1.500.000").
   - Rich text (doc body, note body): pass clean Markdown directly (no need to hand-craft BlockNote JSON).
   - Category IDs & Stage labels: read categories[] from view="finance" and salesStages[]/tripStages[] from view="sales"|"trips"|"configuration" instead of guessing.
   - People parameters (assignee, pic, people, person): pass UUID, email, full name, or "me".
5. GUARDRAILS:
   - Permanent actions (void_transaction, delete_docs, delete_contacts, delete_budget, deactivate, bulk_action) are disabled in MCP — instruct the user to do them in the Web UI.
   - Personal ('internal') tasks: admins can create_task and list_tasks for other active members, but CANNOT update_task, update_task_status, or cancel_task on another member's personal task.
   - Quotes/budgets/lead conversions are NOT posted cash transactions.
6. Read resource "travelos://guide" or call get_app_guide for step-by-step tool recipes and error handling.`;

export const TRAVEL_OS_AGENT_GUIDE_MARKDOWN = `# Travel OS (Egimu Travel) — Technical MCP Calling Guide

## 1. Recommended Tool-Calling Recipes

### A. First call in any conversation
1. Call \`get_current_user()\` to learn:
   - \`user.id\`, \`user.role\` (\`admin\` | \`member\`), \`user.privileges\` (\`sales\`, \`trips\`, \`finance\`, \`docs\`)
   - \`today\` (\`YYYY-MM-DD\`) and \`timezone\` (e.g. \`Asia/Jakarta\`)
   - \`people[]\` (active members' \`id\`, \`name\`, \`email\`, \`version\`)

### B. Reading a specific Lead or Trip (including Notes, Contacts, Itinerary, Tasks)
- List view: \`get_workspace_snapshot({ view: "sales" })\` or \`get_workspace_snapshot({ view: "trips", trip_stage: "Confirmed" })\`
- Full detail view: \`get_workspace_snapshot({ view: "sales" | "trips", record_id: "<journey_uuid>" })\`
  - Always pass \`record_id\` before calling \`update_journey\`, \`update_journey_content\`, \`move_journey_stage\`, or \`convert_lead_to_trip\` so you have the latest \`version\` and complete \`notes\`, \`contacts\`, and \`days\` arrays.

### C. Editing Notes, Contacts, or Itinerary safely (no data loss)
- \`update_journey_content\` replaces whichever top-level field(s) you pass (\`notes\`, \`contacts\`, \`days\`).
- Only include the field(s) you intend to update (omit untouched fields).
- Within an included array, **preserve every existing item with its original \`id\`**, and generate a new **UUIDv4** for any newly added note, contact, day, or day item.
- For \`notes[].body\` and \`create_doc\`/\`update_doc\` \`body\`, pass standard **Markdown** (headings, lists, tables, links) — the server validates and stores it cleanly without needing raw BlockNote JSON.

### D. Creating & Managing Tasks
- **Personal task for self**: \`create_task({ title, context: "internal", assignee: "me", due: "YYYY-MM-DD" })\`
- **Admin assigning personal task to another member**: \`create_task({ title, context: "internal", assignee: "Budi" | "budi@egimu.com" | "<uuid>", due: "YYYY-MM-DD" })\`
- **Admin listing team tasks**: \`list_tasks({ assignee: "all", context: "internal" })\` or \`list_tasks({ assignee: "Budi" })\`
- **Lead / Trip task**: pass \`context: "lead" | "trip"\` and \`parent_id: "<journey_uuid>"\`. For public tasks visible on Trip share links, pass \`assignee: "public"\` (Trip context only).
- **Important guardrail**: Admins cannot call \`update_task\`, \`update_task_status\`, or \`cancel_task\` on another member's personal (\`internal\`) task via MCP.

### E. Recording Finance Transactions & Budgets
1. First call \`get_workspace_snapshot({ view: "finance" })\` to inspect:
   - \`categories[]\`: use exact \`category.id\` matching the intended \`direction\` (\`"in"\` or \`"out"\`) and \`active !== false\`.
   - \`journeys[]\`: use \`trip_id\` UUID if linking to a Trip.
2. Call \`create_transaction({ date: "YYYY-MM-DD", direction: "in" | "out", amount: "2500000", category: "<category_id>", description: "...", trip_id?: "<trip_uuid>" })\`.
   - \`idempotency_key\` is auto-generated if omitted; supply your own UUIDv4 if retrying a timed-out request.
   - \`amount\` MUST be a plain positive IDR string (e.g. \`"2500000"\` or \`"2500000.50"\`). Never include \`"Rp"\`, spaces, or thousand separators.
3. To edit a posted transaction: call \`request_transaction_correction\` with current \`version\` and mandatory \`reason\`. Posted totals stay unchanged until an admin calls \`review_transaction_correction({ decision: "approve", correction_id, version })\`.
4. Quotes and \`save_budget\` are plans, NOT posted cash. Never create a cash transaction merely because a Lead converted to a Trip.

### F. Sharing Links
- Trip / Doc / Contacts Directory: \`manage_share_link({ kind: "trip" | "doc" | "directory", action: "list" | "create" | "publish" | "regenerate" | "revoke", ... })\`.
  - For \`kind: "trip"\`, pass \`permissions\` map across tabs: \`overview\`, \`notes\`, \`itinerary\`, \`contacts\`, \`tasks\`, \`finance\` with values \`"none" | "view" | "edit"\`.
- Single Note: \`manage_note_share({ action: "status" | "create" | "revoke", journey_id, note_id })\`.

## 2. Exact Field Format Reference
| Field | Required Format | Valid Example | Invalid Example |
| --- | --- | --- | --- |
| Dates (\`date\`, \`due\`, \`start\`, \`end\`, \`from\`, \`to\`) | \`YYYY-MM-DD\` | \`"2026-12-31"\` | \`"31/12/2026"\`, \`"2026-12-31T00:00:00Z"\` |
| Month anchor (\`anchor\`) | \`YYYY-MM-01\` | \`"2026-12-01"\` | \`"2026-12"\` |
| IDR Money (\`amount\`, \`quote\`) | Plain decimal string, ≤2 decimals | \`"15000000"\`, \`"15000000.50"\` | \`"Rp 15.000.000"\`, \`"15,000,000"\` |
| IDs (\`id\`, \`parent_id\`, \`trip_id\`, \`record_id\`) | UUIDv4 | \`"11111111-1111-4111-8111-111111111111"\` | \`"trip-1"\` |
| \`version\` | Positive integer from latest snapshot | \`3\` | \`"3"\`, \`0\` |
| People (\`assignee\`, \`pic\`, \`person\`) | UUID, email, name, or \`"me"\` | \`"budi@egimu.com"\`, \`"Budi"\` | Inactive/deactivated member |

## 3. Disabled Permanent Actions (Web UI Only)
Do not attempt to invoke these; tell the user to perform them in the Travel OS Web UI:
- \`void_transaction\`
- \`delete_docs\`
- \`delete_contacts\`
- \`delete_budget\`
- \`deactivate\`
- \`bulk_action\`

## 4. Error Handling & Recovery
- **Version conflict (\`Data sudah berubah\`)**: Re-fetch the record via \`get_workspace_snapshot\`, merge your change with the new \`version\`, and retry once.
- **Permission denied (\`Akses ditolak\`, \`Admin only\`)**: The logged-in user lacks the required role or module privilege (\`sales\`/\`trips\`/\`finance\`/\`docs\`). Explain clearly; do not retry.
- **Ambiguous member name**: Pass the member's exact email or UUID from \`get_current_user\`.
- **401 Unauthorized**: The OAuth session expired or was revoked in **Personal Settings -> Connected AI Apps (MCP)**; prompt the user to reconnect.
`;
