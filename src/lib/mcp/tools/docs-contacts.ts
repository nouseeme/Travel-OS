import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { errTool, okTool, type McpExecutor } from "../executor";

export function registerDocsAndContactsTools(
  server: McpServer,
  exec: McpExecutor,
) {
  server.registerTool(
    "create_doc",
    {
      title: "Create Internal Document",
      description:
        "Create a new internal document in the Docs module. Body accepts Markdown or valid BlockNote JSON.",
      inputSchema: {
        title: z.string().trim().min(1).max(200),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Document date (YYYY-MM-DD)."),
        category: z.string().trim().min(1).max(100),
        body: z.string().max(250000),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "create_doc",
          timezone: args.timezone,
          data: {
            title: args.title,
            date: args.date,
            category: args.category,
            body: args.body,
          },
        });
        return okTool({ id, message: "Dokumen internal berhasil dibuat." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "update_doc",
    {
      title: "Update Internal Document",
      description:
        "Update an existing internal document. Requires current document version. (Deleting docs is restricted to Web UI.)",
      inputSchema: {
        id: z.uuid(),
        version: z.number().int().positive(),
        title: z.string().trim().min(1).max(200),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        category: z.string().trim().min(1).max(100),
        body: z.string().max(250000),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "update_doc",
          id: args.id,
          version: args.version,
          timezone: args.timezone,
          data: {
            title: args.title,
            date: args.date,
            category: args.category,
            body: args.body,
          },
        });
        return okTool({ id, message: "Dokumen internal diperbarui." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "save_template",
    {
      title: "Save Template",
      description:
        "Create or update a reusable template for lead_note, trip_note, internal_doc, or itinerary.",
      inputSchema: {
        id: z.uuid().optional().describe("Existing template UUID when updating."),
        version: z.number().int().positive().optional(),
        name: z.string().trim().min(1).max(120),
        kind: z.enum(["lead_note", "trip_note", "itinerary", "internal_doc"]),
        content: z.union([
          z.string().max(250000),
          z.array(
            z.object({
              title: z.string().trim().min(1).max(160),
              items: z.array(
                z.object({
                  name: z.string().trim().min(1).max(200),
                  description: z.string().max(5000).default(""),
                }),
              ),
            }),
          ),
        ]),
        active: z.boolean().default(true),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "save_template",
          id: args.id,
          version: args.version,
          timezone: args.timezone,
          data: {
            name: args.name,
            kind: args.kind,
            content: args.content,
            active: args.active,
          },
        });
        return okTool({ id, message: "Template tersimpan." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "edit_contact",
    {
      title: "Edit Contact",
      description:
        "Update a contact in the shared directory. (Deleting contacts is restricted to Web UI.)",
      inputSchema: {
        id: z.uuid(),
        version: z.number().int().positive(),
        name: z.string().trim().min(1).max(200),
        role: z.string().max(200).default(""),
        organization: z.string().max(200).default(""),
        phone: z.string().max(80).default(""),
        email: z.string().max(200).default(""),
        note: z.string().max(5000).default(""),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "edit_contact",
          id: args.id,
          version: args.version,
          timezone: args.timezone,
          data: {
            contact: {
              id: args.id,
              version: args.version,
              name: args.name,
              role: args.role,
              organization: args.organization,
              phone: args.phone,
              email: args.email,
              note: args.note,
            },
          },
        });
        return okTool({ id, message: "Kontak diperbarui." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "save_internal_contacts",
    {
      title: "Save Internal Contacts List",
      description:
        "Save the workspace internal contacts list (pass the full list + current internalContacts.version from docs snapshot).",
      inputSchema: {
        version: z.number().int().positive(),
        contacts: z
          .array(
            z.object({
              id: z.uuid(),
              version: z.number().int().positive().optional(),
              name: z.string().trim().min(1).max(200),
              role: z.string().max(200).default(""),
              organization: z.string().max(200).default(""),
              phone: z.string().max(80).default(""),
              email: z.string().max(200).default(""),
              note: z.string().max(5000).default(""),
            }),
          )
          .max(100),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "save_internal_contacts",
          version: args.version,
          timezone: args.timezone,
          data: { contacts: args.contacts },
        });
        return okTool({ id, message: "Daftar kontak internal tersimpan." });
      } catch (e) {
        return errTool(e);
      }
    },
  );
}
