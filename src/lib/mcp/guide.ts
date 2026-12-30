export const TRAVEL_OS_MCP_INSTRUCTIONS = `You are connected to Travel OS (Egimu Travel) via its Remote MCP Server.
Every request runs under the authenticated user's personal Travel OS account, role ('admin' or 'member'), and explicit module privileges ('sales', 'trips', 'finance', 'docs').

Core operating rules (follow strictly):
1. ALWAYS call get_current_user or get_workspace_snapshot before mutating existing records so you have the latest 'version' (optimistic locking) and existing nested arrays (notes, contacts, itinerary days) to avoid overwriting data.
2. Financial integrity: Cash result = posted money in - posted money out (IDR only, max 2 decimals). Quotes and budgets are NOT posted cash. Never record a transaction just because a lead was won or converted. Editing a posted transaction submits a correction request until an admin approves it.
3. Permanent destructive actions are intentionally disabled in MCP: void_transaction, delete_docs, delete_contacts, delete_budget, deactivate, and bulk_action must be performed by the user in the Travel OS Web UI.
4. Personal ('internal') tasks:
   - Regular members can only create, list, and manage their own personal tasks.
   - Admins can create and list personal tasks for other active members (pass name, email, or UUID as assignee), but CANNOT edit, change status, or cancel another member's personal task via MCP.
5. Audit trail: All MCP writes and CSV exports are automatically logged under the authenticated user with metadata.source = "mcp".
6. If you are unsure about any Travel OS workflow, field format, or permission rule, read the resource "travelos://guide" or call the tool "get_app_guide".`;

export const TRAVEL_OS_AGENT_GUIDE_MARKDOWN = `# Travel OS (Egimu Travel) — AI Agent Playbook & Workflow Guide

## 1. Identity, Roles & Permissions
- Every MCP call runs as the logged-in Travel OS user.
- Roles: \`admin\` and \`member\`. Note that admins still have explicit module privileges (\`sales\`, \`trips\`, \`finance\`, \`docs\` with levels \`none\`, \`view\`, \`edit\`).
- Start a session with \`get_current_user\` to inspect the user's role, privileges, workspace timezone, today's business date, and active team members.
- People lookup: tools accepting \`assignee\`, \`pic\`, \`people\`, or \`person\` accept a member's **name**, **email**, **UUID**, or \`"me"\`.

## 2. Optimistic Locking (\`version\`)
- Updates to tasks, journeys, transactions, docs, contacts, templates, stages, categories, budgets, and people require the record's current \`version\`.
- Always fetch the latest snapshot (\`get_workspace_snapshot\` with \`record_id\` when editing a specific Lead/Trip) before updating.
- For \`update_journey_content\` (notes, contacts, itinerary days) and \`save_internal_contacts\`, always include existing items you want to preserve — passing a partial array replaces the stored list.

## 3. Tasks & Home
- Contexts:
  - \`internal\`: personal task (no parent).
  - \`lead\`: linked to an active Sales Lead (\`parent_id\` required).
  - \`trip\`: linked to an active Trip (\`parent_id\` required; supports \`assignee: "public"\` for external trip share links).
- Statuses: \`Assigned\` -> \`Doing\` -> \`Done\`.
- **Admin personal task rule**:
  - Admins can \`create_task(context="internal", assignee="<name/email/uuid>")\` and \`list_tasks(assignee="all" | "<name/email/uuid>")\` for other active members.
  - Admins **cannot** call \`update_task\`, \`update_task_status\`, or \`cancel_task\` on another member's personal (\`internal\`) task via MCP.
  - Non-admins can only create, list, and manage their own personal tasks.

## 4. Sales CRM & Trips Lifecycle
- **Sales Leads** (\`kind: "lead"\`): default stages \`Drafts\` -> \`Contacted\` -> \`Prospect\`. Moving stage never creates a Trip.
- **Convert Lead to Trip**: use \`convert_lead_to_trip\`. Atomically copies notes, contacts, itinerary, and open tasks into a new Trip (\`Planned\`) and archives the source Lead. Creates **no** cash transaction.
- **Trips** (\`kind: "trip"\`): stages \`Planned\` -> \`Confirmed\` -> \`In Progress\`. Confirmed trips automatically advance to \`In Progress\` at H-2 in workspace time (default \`Asia/Jakarta\`).
- **Archive & Restore**: \`archive\` is reversible via \`restore\` (pass a valid \`pic\` if needed). Archived records are read-only until restored.

## 5. Finance & IDR Rules
- Currency: **IDR only**, positive decimal strings with up to 2 decimal places (e.g. \`"1500000"\` or \`"1500000.50"\`).
- \`create_transaction\`: records posted cash in/out. Always fetch \`get_workspace_snapshot(view="finance")\` first to use a valid active \`category\` ID.
- \`request_transaction_correction\`: proposes edits to a posted transaction with a mandatory \`reason\`. Posted totals do not change until an admin calls \`review_transaction_correction(decision="approve")\`.
- \`save_budget\`: sets planned IDR amounts per Trip + category (does not affect posted cash totals).
- \`export_finance_csv\`: exports filtered transactions as CSV (audited).

## 6. Internal Docs, Templates & Contacts
- \`create_doc\` / \`update_doc\`: body accepts clean Markdown or valid BlockNote JSON.
- \`save_template\` / \`apply_template\`: supports \`lead_note\`, \`trip_note\`, \`itinerary\`, and \`internal_doc\`.
- \`edit_contact\` / \`save_internal_contacts\`: contacts are stored relationally; editing a shared contact updates it across linked journeys.

## 7. Sharing & External Collaborators
- \`manage_share_link\`: manages expiring/revocable share links for \`trip\` (with per-tab \`none\`/\`view\`/\`edit\` permissions), \`doc\`, or \`directory\`.
- \`manage_note_share\`: creates/checks/revokes share links for an individual Lead/Trip note.
- \`review_trip_submission\`: approves or rejects external collaborator Finance/Trip submissions.

## 8. Disabled Permanent Actions (Web UI Only)
The following actions are intentionally blocked in MCP and must be done directly in Travel OS Web UI:
- \`void_transaction\`
- \`delete_docs\`
- \`delete_contacts\`
- \`delete_budget\`
- \`deactivate\` (member deactivation)
- \`bulk_action\`

## 9. Audit & Revocation
- All MCP mutations and CSV exports are recorded in Audit History under the logged-in user with \`metadata.source = "mcp"\` and \`metadata.client\`.
- Users can view or revoke connected AI apps anytime in **Personal Settings -> Connected AI Apps (MCP)**.
`;
