import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { errTool, okTool, type McpExecutor } from "../executor";

export function registerJourneyTools(server: McpServer, exec: McpExecutor) {
  server.registerTool(
    "create_journey",
    {
      title: "Create Lead or Trip",
      description:
        "Create a new Sales Lead (kind='lead') or Trip (kind='trip') in Travel OS. PIC and team members can be passed as names, emails, or UUIDs.",
      inputSchema: {
        kind: z.enum(["lead", "trip"]),
        name: z.string().trim().min(1).max(200).describe("Lead or Trip name."),
        client: z.string().max(200).optional().describe("Client name/company."),
        pic: z.string().optional().describe("PIC name, email, or UUID (defaults to current user)."),
        people: z
          .array(z.string())
          .optional()
          .describe("Additional team member names, emails, or UUIDs."),
        stage: z.string().max(100).optional().describe("Initial stage label/key."),
        trip_type: z.string().max(100).optional(),
        client_type: z.string().max(100).optional(),
        start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).optional(),
        end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).optional(),
        guests: z.number().int().min(0).nullable().optional(),
        quote: z
          .string()
          .optional()
          .describe("Positive IDR decimal string (e.g. '15000000' or '15000000.00')."),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const snap = await exec.getSnapshot("home");
        const picId = await exec.resolvePersonId(args.pic, { snapshot: snap });
        const peopleIds = args.people
          ? await Promise.all(
              args.people.map((p) => exec.resolvePersonId(p, { snapshot: snap })),
            )
          : [];
        const id = await exec.runCommand({
          action: "create_journey",
          timezone: args.timezone,
          data: {
            kind: args.kind,
            name: args.name,
            client: args.client || "",
            pic: picId,
            people: peopleIds,
            ...(args.stage ? { stage: args.stage } : {}),
            trip_type: args.trip_type || "",
            client_type: args.client_type || "",
            start: args.start || "",
            end: args.end || "",
            guests: args.guests ?? null,
            quote: args.quote || "",
          },
        });
        return okTool({ id, message: `${args.kind === "lead" ? "Lead" : "Trip"} berhasil dibuat.` });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "update_journey",
    {
      title: "Update Lead or Trip Overview",
      description:
        "Update overview metadata of an active Lead or Trip (name, client, PIC, team, dates, guests, quote). Requires current journey version.",
      inputSchema: {
        id: z.uuid(),
        version: z.number().int().positive(),
        name: z.string().trim().min(1).max(200),
        client: z.string().max(200).optional(),
        pic: z.string().optional(),
        people: z.array(z.string()).optional(),
        trip_type: z.string().max(100).optional(),
        client_type: z.string().max(100).optional(),
        start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).optional(),
        end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).optional(),
        guests: z.number().int().min(0).nullable().optional(),
        quote: z.string().optional(),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const snap = await exec.getSnapshot("home");
        const picId = await exec.resolvePersonId(args.pic, { snapshot: snap });
        const peopleIds = args.people
          ? await Promise.all(
              args.people.map((p) => exec.resolvePersonId(p, { snapshot: snap })),
            )
          : [];
        const id = await exec.runCommand({
          action: "update_journey",
          id: args.id,
          version: args.version,
          timezone: args.timezone,
          data: {
            name: args.name,
            client: args.client || "",
            pic: picId,
            people: peopleIds,
            trip_type: args.trip_type || "",
            client_type: args.client_type || "",
            start: args.start || "",
            end: args.end || "",
            guests: args.guests ?? null,
            quote: args.quote || "",
          },
        });
        return okTool({ id, message: "Perubahan overview tersimpan." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "update_journey_content",
    {
      title: "Update Journey Notes, Contacts, or Itinerary",
      description:
        "Save notes, contacts, and/or itinerary days for a Lead or Trip. Fetch the journey snapshot first to preserve existing items and pass the current version.",
      inputSchema: {
        id: z.uuid(),
        version: z.number().int().positive(),
        notes: z
          .array(
            z.object({
              id: z.uuid(),
              title: z.string().trim().min(1).max(120),
              body: z.string().max(250000),
            }),
          )
          .max(30)
          .optional(),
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
          .max(100)
          .optional(),
        days: z
          .array(
            z.object({
              id: z.uuid(),
              title: z.string().trim().min(1).max(160),
              items: z
                .array(
                  z.object({
                    id: z.uuid(),
                    name: z.string().trim().min(1).max(200),
                    description: z.string().max(5000).default(""),
                  }),
                )
                .max(100),
            }),
          )
          .max(60)
          .optional(),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const data: Record<string, unknown> = {};
        if (args.notes !== undefined) data.notes = args.notes;
        if (args.contacts !== undefined) data.contacts = args.contacts;
        if (args.days !== undefined) data.days = args.days;
        const id = await exec.runCommand({
          action: "content",
          id: args.id,
          version: args.version,
          timezone: args.timezone,
          data,
        });
        return okTool({ id, message: "Konten journey tersimpan." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "move_journey_stage",
    {
      title: "Move Lead or Trip Stage",
      description:
        "Move a Lead or Trip to another pipeline stage (e.g. 'Drafts', 'Contacted', 'Prospect', 'Lost', 'Planned', 'Confirmed', 'In Progress', 'Completed', 'Cancelled').",
      inputSchema: {
        id: z.uuid(),
        version: z.number().int().positive(),
        stage: z.string().trim().min(1).max(100),
        lost_reason: z.string().max(500).optional(),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "stage",
          id: args.id,
          version: args.version,
          timezone: args.timezone,
          data: {
            stage: args.stage,
            ...(args.lost_reason !== undefined ? { lost_reason: args.lost_reason } : {}),
          },
        });
        return okTool({ id, stage: args.stage, message: "Stage berhasil dipindahkan." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "convert_lead_to_trip",
    {
      title: "Convert Lead to Trip",
      description:
        "Convert an active Sales Lead into a new Trip, copying notes, contacts, itinerary, and open tasks.",
      inputSchema: {
        id: z.uuid().describe("Lead UUID."),
        version: z.number().int().positive(),
        pic: z.string().optional().describe("Trip PIC name, email, or UUID (defaults to current user)."),
        stage: z.string().max(100).optional().describe("Initial trip stage (optional)."),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const picId = args.pic ? await exec.resolvePersonId(args.pic) : undefined;
        const tripId = await exec.runCommand({
          action: "convert",
          id: args.id,
          version: args.version,
          timezone: args.timezone,
          data: {
            ...(picId ? { pic: picId } : {}),
            ...(args.stage ? { stage: args.stage } : {}),
          },
        });
        return okTool({ trip_id: tripId, message: "Lead berhasil dikonversi menjadi Trip." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "archive_or_restore_journey",
    {
      title: "Archive or Restore Lead/Trip",
      description:
        "Archive an active Lead/Trip (reversible) or restore an archived/lost Lead/Trip back to active.",
      inputSchema: {
        operation: z.enum(["archive", "restore"]),
        id: z.uuid(),
        version: z.number().int().positive(),
        pic: z
          .string()
          .optional()
          .describe("For restore: optional new PIC name, email, or UUID."),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const data: Record<string, unknown> = {};
        if (args.operation === "restore" && args.pic) {
          data.pic = await exec.resolvePersonId(args.pic);
        }
        const id = await exec.runCommand({
          action: args.operation,
          id: args.id,
          version: args.version,
          timezone: args.timezone,
          data,
        });
        return okTool({
          id,
          message:
            args.operation === "archive"
              ? "Journey berhasil diarsipkan."
              : "Journey berhasil dipulihkan.",
        });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "apply_template",
    {
      title: "Apply Template to Journey",
      description:
        "Apply a saved note or itinerary template to an active Lead or Trip.",
      inputSchema: {
        journey_id: z.uuid(),
        version: z.number().int().positive(),
        template_id: z.uuid(),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "apply_template",
          id: args.journey_id,
          version: args.version,
          timezone: args.timezone,
          data: { template: args.template_id },
        });
        return okTool({ id, message: "Template berhasil diterapkan." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "set_trip_view",
    {
      title: "Set Trip View Preference",
      description: "Switch user's default Trips view between 'board' and 'calendar'.",
      inputSchema: {
        view: z.enum(["board", "calendar"]),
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
          action: "trip_view",
          data: { view: args.view },
        });
        return okTool({ id, view: args.view, message: "Preferensi tampilan Trip tersimpan." });
      } catch (e) {
        return errTool(e);
      }
    },
  );
}
