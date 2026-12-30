import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { errTool, okTool, type McpExecutor } from "./executor";
import {
  TRAVEL_OS_AGENT_GUIDE_MARKDOWN,
  TRAVEL_OS_MCP_INSTRUCTIONS,
} from "./guide";
import { registerTaskTools } from "./tools/tasks";
import { registerJourneyTools } from "./tools/journeys";
import { registerFinanceTools } from "./tools/finance";
import { registerDocsAndContactsTools } from "./tools/docs-contacts";
import { registerAdminAndShareTools } from "./tools/admin-shares";

export function createTravelOsMcpServer(exec: McpExecutor): McpServer {
  const server = new McpServer(
    {
      name: "travel-os",
      version: "1.0.0",
    },
    {
      instructions: TRAVEL_OS_MCP_INSTRUCTIONS,
    },
  );

  // Expose full operational playbook as an MCP Resource and a read-only tool
  server.registerResource(
    "travel-os-guide",
    "travelos://guide",
    {
      title: "Travel OS Agent Playbook & Workflow Guide",
      description:
        "Complete operational guide, permission rules, IDR cash semantics, optimistic locking conventions, and MCP guardrails for Travel OS.",
      mimeType: "text/markdown",
    },
    async () => ({
      contents: [
        {
          uri: "travelos://guide",
          mimeType: "text/markdown",
          text: TRAVEL_OS_AGENT_GUIDE_MARKDOWN,
        },
      ],
    }),
  );

  server.registerTool(
    "get_app_guide",
    {
      title: "Get Travel OS Workflow Guide",
      description:
        "Return the complete Travel OS operational playbook, workflow rules (Sales, Trips, Tasks, Finance IDR semantics, optimistic locking, sharing, and MCP guardrails). Call this whenever unsure about Travel OS business rules.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => ({
      content: [
        {
          type: "text" as const,
          text: TRAVEL_OS_AGENT_GUIDE_MARKDOWN,
        },
      ],
    }),
  );

  // Core workspace read & discovery tools
  server.registerTool(
    "get_current_user",
    {
      title: "Get Current User & Team Directory",
      description:
        "Return the authenticated Travel OS user (id, name, email, role, privileges), workspace timezone/today, and active team members list for resolving names/emails.",
      inputSchema: {
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const snap = await exec.getSnapshot("home", { timezone: args.timezone });
        return okTool({
          user: snap.user,
          timezone: snap.timezone,
          today: snap.today,
          people: exec.formatPeopleIndex(snap.people),
        });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "get_workspace_snapshot",
    {
      title: "Get Workspace Snapshot",
      description:
        "Read any Travel OS view: 'home', 'sales', 'trips', 'finance', 'docs', 'people', 'configuration', or 'audit'. Supports optional record_id (e.g. a specific Lead or Trip UUID to retrieve full notes/contacts/itinerary/tasks) and filters.",
      inputSchema: {
        view: z.enum([
          "home",
          "sales",
          "trips",
          "finance",
          "docs",
          "people",
          "configuration",
          "audit",
        ]),
        record_id: z
          .uuid()
          .optional()
          .describe("Optional Lead/Trip/Doc UUID to fetch full record details."),
        search: z.string().max(200).optional(),
        lifecycle: z.enum(["active", "archive"]).optional(),
        pic: z.string().max(50).optional(),
        assignee: z.string().max(50).optional(),
        context: z.enum(["internal", "lead", "trip"]).optional(),
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        direction: z.enum(["in", "out"]).optional(),
        category: z.string().max(100).optional(),
        trip: z.string().max(50).optional(),
        status: z.enum(["posted", "void", "all"]).optional(),
        trip_sort: z
          .enum(["manual", "nearest", "latest", "name_asc", "name_desc"])
          .optional(),
        trip_stage: z.string().max(100).optional(),
        departure_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        departure_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        budget_trip: z.uuid().optional(),
        actor: z.uuid().optional(),
        action: z.string().max(80).optional(),
        page: z.string().regex(/^\d+$/).optional(),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { view, record_id, ...filters } = args;
        const snap = await exec.getSnapshot(view, filters, record_id);
        return okTool(snap);
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "get_insights",
    {
      title: "Get Workspace Insights",
      description:
        "Retrieve analytics & insights: 'sales' (lead aging/pending/overdue), 'calendar' (trip schedule), or 'comparison' (period finance comparison).",
      inputSchema: {
        mode: z.enum(["sales", "calendar", "comparison"]),
        pic: z.string().max(50).optional(),
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        period: z.enum(["month", "quarter"]).optional(),
        anchor: z
          .string()
          .regex(/^\d{4}-\d{2}-01$/)
          .optional(),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { mode, ...filters } = args;
        const data = await exec.backend.insights(mode, filters);
        return okTool(data);
      } catch (e) {
        return errTool(e);
      }
    },
  );

  registerTaskTools(server, exec);
  registerJourneyTools(server, exec);
  registerFinanceTools(server, exec);
  registerDocsAndContactsTools(server, exec);
  registerAdminAndShareTools(server, exec);

  return server;
}
