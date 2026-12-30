import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { errTool, okTool, type McpExecutor } from "../executor";

export function registerTaskTools(server: McpServer, exec: McpExecutor) {
  server.registerTool(
    "list_tasks",
    {
      title: "List Tasks",
      description:
        "List tasks from Travel OS Home view. Supports filtering by assignee ('me', 'all' for admin, or member name/email/UUID), context ('internal', 'lead', 'trip'), and due date range. Admins can view personal ('internal') tasks of other team members.",
      inputSchema: {
        assignee: z
          .string()
          .optional()
          .describe(
            "Filter assignee: 'me' (default), 'all' (admin only), or member name/email/UUID.",
          ),
        context: z
          .enum(["internal", "lead", "trip"])
          .optional()
          .describe("Filter by task context."),
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Due date start (YYYY-MM-DD)."),
        to: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Due date end (YYYY-MM-DD)."),
        timezone: z.string().optional().describe("IANA timezone, e.g. Asia/Jakarta."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        let assigneeFilter: string | undefined;
        if (args.assignee && args.assignee.toLowerCase() === "all") {
          assigneeFilter = "all";
        } else if (args.assignee) {
          assigneeFilter = await exec.resolvePersonId(args.assignee);
        }
        const snap = await exec.getSnapshot("home", {
          assignee: assigneeFilter,
          context: args.context,
          from: args.from,
          to: args.to,
          timezone: args.timezone,
        });
        const peopleById = Object.fromEntries(
          snap.people.map((p) => [p.id, { name: p.name, email: p.email }]),
        );
        return okTool({
          user: { id: snap.user.id, name: snap.user.name, role: snap.user.role },
          today: snap.today,
          total_open_home_tasks: snap.homeTaskCount ?? snap.tasks.length,
          tasks: snap.tasks.map((t) => ({
            ...t,
            assignee_info: peopleById[t.assignee] || null,
          })),
          reassignment: snap.reassignment,
        });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "create_task",
    {
      title: "Create Task",
      description:
        "Create a new task in Travel OS. Supports personal ('internal') tasks as well as 'lead' and 'trip' tasks. If the logged-in user has role='admin', they can assign personal ('internal') tasks to any active workspace member by name, email, or UUID. Non-admins can only create personal tasks for themselves.",
      inputSchema: {
        title: z.string().trim().min(1).max(200).describe("Task title."),
        description: z.string().max(5000).optional().describe("Task description/notes."),
        context: z
          .enum(["internal", "lead", "trip"])
          .default("internal")
          .describe("'internal' for personal task, or 'lead'/'trip' for journey task."),
        parent_id: z
          .uuid()
          .optional()
          .describe("Required when context is 'lead' or 'trip'; must be omitted for 'internal'."),
        assignee: z
          .string()
          .optional()
          .describe(
            "Assignee name, email, UUID, 'me' (default), or 'public' (trip tasks only). Admins may assign 'internal' tasks to other members.",
          ),
        due: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Optional due date (YYYY-MM-DD)."),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const assigneeId = await exec.resolvePersonId(args.assignee, {
          allowPublic: args.context === "trip",
        });
        const id = await exec.runCommand({
          action: "create_task",
          timezone: args.timezone,
          data: {
            title: args.title,
            description: args.description || "",
            context: args.context,
            parent: args.context === "internal" ? null : args.parent_id || null,
            assignee: assigneeId,
            due: args.due || "",
          },
        });
        return okTool({ id, message: "Task berhasil dibuat.", assignee_id: assigneeId });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "update_task",
    {
      title: "Update Task",
      description:
        "Update a task's title, description, due date, or assignee. Requires the current task version for optimistic locking. Note: via MCP, admins cannot edit another member's personal ('internal') task.",
      inputSchema: {
        id: z.uuid().describe("Task UUID."),
        version: z.number().int().positive().describe("Current task version."),
        title: z.string().trim().min(1).max(200),
        description: z.string().max(5000).optional(),
        assignee: z
          .string()
          .describe("Assignee name, email, UUID, or 'me' ('public' allowed on trip tasks)."),
        due: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .or(z.literal(""))
          .optional(),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const assigneeId = await exec.resolvePersonId(args.assignee, {
          allowPublic: true,
        });
        const id = await exec.runCommand({
          action: "update_task",
          id: args.id,
          version: args.version,
          timezone: args.timezone,
          data: {
            title: args.title,
            description: args.description || "",
            assignee: assigneeId,
            due: args.due || "",
          },
        });
        return okTool({ id, message: "Task berhasil diperbarui." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "update_task_status",
    {
      title: "Update Task Status",
      description:
        "Move a task to 'Assigned', 'Doing', or 'Done'. Requires current task version. Note: via MCP, admins cannot change the status of another member's personal ('internal') task.",
      inputSchema: {
        id: z.uuid().describe("Task UUID."),
        version: z.number().int().positive().describe("Current task version."),
        status: z.enum(["Assigned", "Doing", "Done"]),
        timezone: z.string().optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "task_status",
          id: args.id,
          version: args.version,
          timezone: args.timezone,
          data: { status: args.status },
        });
        return okTool({ id, status: args.status, message: "Status task diperbarui." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "cancel_task",
    {
      title: "Cancel Task",
      description:
        "Cancel an active task. Requires current task version. Note: via MCP, admins cannot cancel another member's personal ('internal') task.",
      inputSchema: {
        id: z.uuid().describe("Task UUID."),
        version: z.number().int().positive().describe("Current task version."),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "cancel_task",
          id: args.id,
          version: args.version,
          timezone: args.timezone,
        });
        return okTool({ id, message: "Task dibatalkan." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "reorder_board",
    {
      title: "Reorder Kanban Board",
      description:
        "Save manual card order within a kanban column for 'tasks', 'sales', or 'trips' board.",
      inputSchema: {
        board: z.enum(["tasks", "sales", "trips"]),
        column: z.string().min(1).max(100).describe("Column key/label (e.g. 'Assigned', 'Drafts', 'Planned')."),
        order: z.array(z.uuid()).min(1).max(150).describe("Ordered list of record UUIDs in this column."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "board_move",
          data: { board: args.board, column: args.column, order: args.order },
        });
        return okTool({ id, message: "Urutan board tersimpan." });
      } catch (e) {
        return errTool(e);
      }
    },
  );
}
