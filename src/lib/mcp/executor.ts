import { z } from "zod";
import { randomBytes } from "node:crypto";
import { AppError, csv, money, validateContent } from "@/lib/domain";
import { parseFilters } from "@/lib/filters";
import { readNoteDocument } from "@/lib/note-document";
import { shareSlug } from "@/lib/share-token";
import { validTimezone } from "@/lib/time";
import type { Person, Snapshot, Task, Transaction } from "@/lib/model";
import type { McpAuthContext } from "./oauth-utils";

export const BLOCKED_MCP_ACTIONS = new Set([
  "void_transaction",
  "delete_docs",
  "delete_contacts",
  "delete_budget",
  "deactivate",
  "bulk_action",
]);

export type SnapshotView =
  | "home"
  | "sales"
  | "trips"
  | "finance"
  | "docs"
  | "people"
  | "configuration"
  | "audit";

export interface McpCommandInput {
  action: string;
  id?: string;
  version?: number;
  timezone?: string;
  data?: Record<string, unknown>;
}

export interface McpBackend {
  snapshot(
    view: SnapshotView,
    filters?: Record<string, unknown>,
    recordId?: string | null,
  ): Promise<Snapshot>;
  command(command: McpCommandInput): Promise<string>;
  updateInvitation(
    invitationId: string,
    privileges: Record<string, unknown>,
    version: number,
  ): Promise<string>;
  insights(
    mode: "sales" | "calendar" | "comparison",
    filters?: Record<string, unknown>,
  ): Promise<unknown>;
  exportRows(filters?: Record<string, unknown>): Promise<Transaction[]>;
  shareManage(
    kind: "trip" | "doc" | "directory" | "note",
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>>;
}

export class McpExecutor {
  constructor(
    public readonly auth: McpAuthContext,
    public readonly backend: McpBackend,
    public readonly appOrigin: string,
  ) {}

  async getSnapshot(
    view: SnapshotView,
    rawFilters: Record<string, unknown> = {},
    recordId?: string,
  ): Promise<Snapshot> {
    if (recordId) z.uuid().parse(recordId);
    const cleaned = Object.fromEntries(
      Object.entries(rawFilters).filter(
        ([, v]) => v !== undefined && v !== null && v !== "",
      ),
    );
    const filters = parseFilters(cleaned);
    return this.backend.snapshot(view, filters, recordId || null);
  }

  async resolvePersonId(
    identifier: string | undefined,
    options: { allowPublic?: boolean; snapshot?: Snapshot } = {},
  ): Promise<string> {
    const trimmed = (identifier || "").trim();
    const snap = options.snapshot || (await this.getSnapshot("home"));

    if (!trimmed || trimmed.toLowerCase() === "me" || trimmed.toLowerCase() === "self") {
      return snap.user.id;
    }
    if (options.allowPublic && trimmed.toLowerCase() === "public") {
      return "public";
    }

    const activePeople = snap.people.filter((p) => p.status === "active");
    if (z.uuid().safeParse(trimmed).success) {
      const exactId = activePeople.find((p) => p.id === trimmed);
      if (exactId) return exactId.id;
      return trimmed;
    }

    const lower = trimmed.toLowerCase();
    const byEmail = activePeople.find((p) => p.email.toLowerCase() === lower);
    if (byEmail) return byEmail.id;

    const exactName = activePeople.filter(
      (p) => p.name.trim().toLowerCase() === lower,
    );
    if (exactName.length === 1) return exactName[0].id;

    const partialName = activePeople.filter((p) =>
      p.name.trim().toLowerCase().includes(lower),
    );
    if (partialName.length === 1) return partialName[0].id;
    if (partialName.length > 1) {
      const candidates = partialName
        .map((p) => `${p.name} (${p.email})`)
        .join(", ");
      throw new AppError(
        `Nama "${trimmed}" cocok dengan beberapa anggota aktif: ${candidates}. Gunakan email atau nama lengkap.`,
        400,
      );
    }

    throw new AppError(
      `Anggota aktif "${trimmed}" tidak ditemukan di workspace.`,
      404,
    );
  }

  async assertTaskMutationAllowed(taskId: string): Promise<void> {
    const home = await this.getSnapshot("home");
    if (home.user.role !== "admin") {
      // Non-admin is already blocked by Postgres for any other user's personal task.
      return;
    }
    const allPersonal = await this.getSnapshot("home", {
      assignee: "all",
      context: "internal",
    });
    const target = allPersonal.tasks.find((t: Task) => t.id === taskId);
    if (target && target.context === "internal" && target.assignee !== home.user.id) {
      throw new AppError(
        "Task pribadi milik anggota lain hanya bisa dilihat oleh admin; tidak dapat diedit, diubah status, atau dibatalkan lewat MCP.",
        403,
      );
    }
  }

  validateCommand(command: McpCommandInput): McpCommandInput {
    if (BLOCKED_MCP_ACTIONS.has(command.action)) {
      throw new AppError(
        `Aksi permanen "${command.action}" tidak diizinkan lewat MCP. Lakukan langsung melalui Travel OS Web UI.`,
        403,
      );
    }

    const tz = command.timezone || "UTC";
    validTimezone(tz);

    const data = command.data || {};
    if (command.action === "board_move") {
      z.object({
        board: z.enum(["tasks", "sales", "trips"]),
        column: z.string().min(1).max(100),
        order: z.array(z.uuid()).min(1).max(150),
      })
        .strict()
        .parse(data);
    }
    if (command.action === "save_help_access") {
      z.object({ public: z.boolean() }).strict().parse(data);
    }
    if (command.action === "content") {
      validateContent(data);
    }
    if (command.action === "edit_contact") {
      validateContent({ contacts: [data.contact] });
    }
    if (command.action === "save_internal_contacts") {
      validateContent({ contacts: data.contacts });
    }
    if (["create_doc", "update_doc"].includes(command.action)) {
      z.object({
        title: z.string().trim().min(1).max(200),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        category: z.string().trim().min(1).max(100),
        body: z.string().max(250000),
      }).parse(data);
      readNoteDocument(data.body as string);
    }
    if (
      command.action === "save_template" &&
      typeof data.content === "string"
    ) {
      readNoteDocument(data.content);
    }
    if (["create_transaction", "edit_transaction"].includes(command.action)) {
      money(data.amount);
    }
    if (command.action === "save_budget") {
      money(data.amount, false);
    }
    if (
      "quote" in data &&
      data.quote !== "" &&
      data.quote !== null &&
      data.quote !== undefined
    ) {
      money(data.quote, false);
    }

    return { ...command, timezone: tz, data };
  }

  async runCommand(command: McpCommandInput): Promise<string> {
    const validated = this.validateCommand(command);
    if (
      ["update_task", "task_status", "cancel_task"].includes(validated.action) &&
      validated.id
    ) {
      await this.assertTaskMutationAllowed(validated.id);
    }
    return this.backend.command(validated);
  }

  async exportFinanceCsv(rawFilters: Record<string, unknown> = {}) {
    const cleaned = Object.fromEntries(
      Object.entries(rawFilters).filter(
        ([, v]) => v !== undefined && v !== null && v !== "",
      ),
    );
    const filters = parseFilters(cleaned);
    const rows = await this.backend.exportRows(filters);
    const snap = await this.backend.snapshot("finance", filters, null);
    return {
      filename: `Travel-OS-IDR-${snap.today}.csv`,
      row_count: rows.length,
      csv: csv(rows, snap.journeys, snap.people, snap.categories),
    };
  }

  async manageShare(params: {
    kind: "trip" | "doc" | "directory";
    action: "preview" | "list" | "create" | "publish" | "regenerate" | "revoke";
    tripId?: string;
    docId?: string;
    linkId?: string;
    version?: number;
    days?: number;
    title?: string;
    permissions?: Record<string, "none" | "view" | "edit">;
  }) {
    const token = ["create", "regenerate"].includes(params.action)
      ? `${shareSlug(params.title || "", params.kind === "directory" ? "contacts" : params.kind)}-${randomBytes(16).toString("base64url")}`
      : null;

    const data = await this.backend.shareManage(params.kind, {
      action_name: params.action,
      trip_id: params.tripId || null,
      doc_id: params.docId || null,
      link_id: params.linkId || null,
      expected_version: params.version ?? null,
      permissions: params.permissions || {},
      raw_token: token,
      expiry_days: params.days ?? 7,
    });

    const path = params.kind === "trip" ? "t" : "s";
    const shareUrl = (val: string) => `${this.appOrigin}/${path}/${val}`;
    const { links, ...rest } = data as {
      links?: Array<{ share_token: string; revoked_at: string | null }>;
      [k: string]: unknown;
    };

    return {
      ...rest,
      ...(Array.isArray(links)
        ? {
            links: links
              .filter((l) => !l.revoked_at)
              .map(({ share_token, ...l }) => ({
                ...l,
                url: shareUrl(share_token),
              })),
          }
        : {}),
      ...(token ? { url: shareUrl(token) } : {}),
    };
  }

  async manageNoteShare(params: {
    action: "status" | "create" | "revoke";
    journeyId: string;
    noteId: string;
  }) {
    const data = await this.backend.shareManage("note", {
      action_name: params.action,
      parent_id: params.journeyId,
      target_note_id: params.noteId,
    });
    const rec = data as {
      moduleSlug?: string;
      noteSlug?: string;
      key?: string;
    } | null;
    const url =
      rec && rec.moduleSlug && rec.noteSlug && rec.key
        ? `${this.appOrigin}/${rec.moduleSlug}/note/${rec.noteSlug}?key=${rec.key}`
        : null;
    return { url };
  }

  formatPeopleIndex(people: Person[]) {
    return people.map((p) => ({
      id: p.id,
      name: p.name,
      email: p.email,
      role: p.role,
      status: p.status,
      privileges: p.privileges,
      version: p.version,
    }));
  }
}

export function okTool(payload: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

export function errTool(error: unknown) {
  const message =
    error instanceof AppError
      ? error.message
      : error instanceof z.ZodError
        ? `Input tidak valid: ${error.issues.map((i) => `${i.path.join(".") || "field"}: ${i.message}`).join("; ")}`
        : error instanceof Error
          ? error.message
          : "Permintaan gagal.";
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: message,
      },
    ],
  };
}
