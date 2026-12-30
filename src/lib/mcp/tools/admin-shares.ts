import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { errTool, okTool, type McpExecutor } from "../executor";

const privilegesSchema = z.object({
  sales: z.enum(["none", "view", "edit"]),
  trips: z.enum(["none", "view", "edit"]),
  finance: z.enum(["none", "view", "edit"]),
  docs: z.enum(["none", "view", "edit"]).optional(),
});

export function registerAdminAndShareTools(
  server: McpServer,
  exec: McpExecutor,
) {
  server.registerTool(
    "invite_member",
    {
      title: "Invite Workspace Member",
      description:
        "Admin-only: create an invitation for a new workspace member with specified module privileges. After creating, generate/copy the invitation link from the People view in Travel OS if manual delivery is configured.",
      inputSchema: {
        email: z.email(),
        name: z.string().trim().min(1).max(120),
        privileges: privilegesSchema,
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "invite",
          timezone: args.timezone,
          data: {
            email: args.email,
            name: args.name,
            privileges: args.privileges,
          },
        });
        return okTool({
          id,
          message:
            "Invitation tersimpan. Cek daftar invitation di People untuk mengirim/menyalin link aktivasi.",
        });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "manage_invitation",
    {
      title: "Manage Invitation",
      description:
        "Admin-only: resend, revoke, or update privileges of an existing pending/sent/failed invitation.",
      inputSchema: {
        operation: z.enum(["resend", "revoke", "update_privileges"]),
        invitation_id: z.uuid(),
        version: z.number().int().positive(),
        privileges: privilegesSchema
          .optional()
          .describe("Required when operation is 'update_privileges'."),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (args.operation === "update_privileges") {
          if (!args.privileges) {
            return errTool(new Error("privileges wajib diisi untuk update_privileges."));
          }
          const id = await exec.backend.updateInvitation(
            args.invitation_id,
            args.privileges,
            args.version,
          );
          return okTool({ id, message: "Privilege invitation diperbarui." });
        }
        const id = await exec.runCommand({
          action: args.operation === "resend" ? "resend_invite" : "revoke_invite",
          id: args.invitation_id,
          version: args.version,
          timezone: args.timezone,
        });
        return okTool({
          id,
          message:
            args.operation === "resend"
              ? "Invitation diperbarui untuk dikirim ulang."
              : "Invitation dicabut.",
        });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "update_person",
    {
      title: "Update Member Role & Privileges",
      description:
        "Admin-only: update an active member's role ('admin'/'member') and/or module privileges. (Deactivating members is restricted to Web UI.)",
      inputSchema: {
        person: z.string().describe("Member UUID, email, or name."),
        version: z.number().int().positive(),
        role: z.enum(["admin", "member"]).optional(),
        privileges: privilegesSchema.optional(),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const personId = await exec.resolvePersonId(args.person);
        const data: Record<string, unknown> = {};
        if (args.role) data.role = args.role;
        if (args.privileges) data.privileges = args.privileges;
        const id = await exec.runCommand({
          action: "update_person",
          id: personId,
          version: args.version,
          timezone: args.timezone,
          data,
        });
        return okTool({ id, message: "Role/privilege anggota diperbarui." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "save_pipeline_stage",
    {
      title: "Save or Retire Pipeline Stage",
      description:
        "Admin-only: create, update, or retire a Sales or Trip pipeline stage.",
      inputSchema: {
        kind: z.enum(["sales", "trip"]),
        operation: z.enum(["save", "retire"]),
        id: z.uuid().optional(),
        version: z.number().int().positive().optional(),
        label: z.string().trim().min(1).max(100).optional(),
        position: z.number().int().min(0).optional(),
        semantic: z.enum(["open", "completed", "cancelled"]).optional(),
        is_default: z.boolean().optional(),
        replacement_stage: z
          .string()
          .optional()
          .describe("Replacement stage label/key when retiring an active stage."),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const action =
          args.kind === "sales"
            ? args.operation === "save"
              ? "save_stage"
              : "retire_stage"
            : args.operation === "save"
              ? "save_trip_stage"
              : "retire_trip_stage";
        const data: Record<string, unknown> = {};
        if (args.label !== undefined) data.label = args.label;
        if (args.position !== undefined) data.position = args.position;
        if (args.semantic !== undefined) data.semantic = args.semantic;
        if (args.is_default !== undefined) data.is_default = args.is_default;
        if (args.replacement_stage !== undefined)
          data.replacement = args.replacement_stage;
        const id = await exec.runCommand({
          action,
          id: args.id,
          version: args.version,
          timezone: args.timezone,
          data,
        });
        return okTool({ id, message: "Konfigurasi stage diperbarui." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "save_finance_category",
    {
      title: "Save Finance Category",
      description: "Admin-only: create or update a finance category (direction 'in' or 'out').",
      inputSchema: {
        id: z.string().max(100).optional(),
        version: z.number().int().positive().optional(),
        name: z.string().trim().min(1).max(120),
        direction: z.enum(["in", "out"]),
        active: z.boolean().default(true),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "save_category",
          version: args.version,
          timezone: args.timezone,
          data: {
            ...(args.id ? { id: args.id } : {}),
            name: args.name,
            direction: args.direction,
            active: args.active,
          },
        });
        return okTool({ id, message: "Kategori finance tersimpan." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "save_help_access",
    {
      title: "Save Help Page Access",
      description: "Admin-only: toggle whether the Travel OS /help documentation is publicly accessible.",
      inputSchema: {
        public: z.boolean(),
        version: z.number().int().positive(),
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
          action: "save_help_access",
          version: args.version,
          data: { public: args.public },
        });
        return okTool({ id, public: args.public, message: "Pengaturan akses Help diperbarui." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "save_notification_preferences",
    {
      title: "Save Personal Email Notification Preferences",
      description: "Update the logged-in user's personal email notification preferences.",
      inputSchema: {
        task: z.boolean(),
        journey: z.boolean(),
        finance: z.boolean(),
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
          action: "save_notification_preferences",
          data: {
            task: args.task,
            journey: args.journey,
            finance: args.finance,
          },
        });
        return okTool({ id, message: "Preferensi notifikasi email tersimpan." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "manage_share_link",
    {
      title: "Manage Trip, Doc, or Directory Share Links",
      description:
        "List, preview, create, publish, regenerate, or revoke external share links for a Trip, Internal Doc, or Contacts Directory.",
      inputSchema: {
        kind: z.enum(["trip", "doc", "directory"]),
        action: z.enum(["preview", "list", "create", "publish", "regenerate", "revoke"]),
        trip_id: z.uuid().optional(),
        doc_id: z.uuid().optional(),
        link_id: z.uuid().optional(),
        version: z.number().int().positive().optional(),
        days: z.number().int().min(1).max(30).default(7),
        title: z.string().max(200).optional(),
        permissions: z
          .record(z.string(), z.enum(["none", "view", "edit"]))
          .optional()
          .describe("For trip share links: tab permissions (overview, notes, itinerary, contacts, tasks, finance)."),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await exec.manageShare({
          kind: args.kind,
          action: args.action,
          tripId: args.trip_id,
          docId: args.doc_id,
          linkId: args.link_id,
          version: args.version,
          days: args.days,
          title: args.title,
          permissions: args.permissions,
        });
        return okTool(result);
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "manage_note_share",
    {
      title: "Manage Individual Note Share Link",
      description: "Check status, create, or revoke a shareable link for a single Lead/Trip note.",
      inputSchema: {
        action: z.enum(["status", "create", "revoke"]),
        journey_id: z.uuid(),
        note_id: z.uuid(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await exec.manageNoteShare({
          action: args.action,
          journeyId: args.journey_id,
          noteId: args.note_id,
        });
        return okTool(result);
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "review_trip_submission",
    {
      title: "Approve or Reject External Trip Submission",
      description: "Approve or reject a submission made by an external collaborator via a shared trip link.",
      inputSchema: {
        decision: z.enum(["approve", "reject"]),
        submission_id: z.uuid(),
        version: z.number().int().positive(),
        reason: z.string().max(500).optional(),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action:
            args.decision === "approve"
              ? "approve_submission"
              : "reject_submission",
          id: args.submission_id,
          version: args.version,
          timezone: args.timezone,
          data: args.reason ? { reason: args.reason } : {},
        });
        return okTool({
          id,
          message:
            args.decision === "approve"
              ? "Submission eksternal disetujui."
              : "Submission eksternal ditolak.",
        });
      } catch (e) {
        return errTool(e);
      }
    },
  );
}
