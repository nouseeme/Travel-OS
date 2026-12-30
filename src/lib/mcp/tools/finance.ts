import { z } from "zod";
import { randomUUID } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { errTool, okTool, type McpExecutor } from "../executor";

export function registerFinanceTools(server: McpServer, exec: McpExecutor) {
  server.registerTool(
    "create_transaction",
    {
      title: "Create Finance Transaction",
      description:
        "Record a new posted IDR cash transaction (money in or out), optionally linked to a Trip. Automatically generates an idempotency key if not supplied. Note: voiding transactions is restricted to the Web UI.",
      inputSchema: {
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Transaction date (YYYY-MM-DD)."),
        direction: z.enum(["in", "out"]),
        amount: z
          .string()
          .describe("Positive IDR decimal string (e.g. '2500000' or '2500000.50')."),
        category: z.string().trim().min(1).max(100).describe("Finance category ID from finance snapshot."),
        trip_id: z.uuid().nullable().optional().describe("Optional Trip UUID."),
        title: z.string().max(200).optional(),
        description: z.string().trim().min(1).max(2000),
        idempotency_key: z.uuid().optional(),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const key = args.idempotency_key || randomUUID();
        const id = await exec.runCommand({
          action: "create_transaction",
          timezone: args.timezone,
          data: {
            date: args.date,
            direction: args.direction,
            amount: args.amount,
            category: args.category,
            trip: args.trip_id || "",
            title: args.title || args.description,
            description: args.description,
            idempotency_key: key,
          },
        });
        return okTool({
          id,
          idempotency_key: key,
          message: "Transaksi kas berhasil dicatat.",
        });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "request_transaction_correction",
    {
      title: "Request Transaction Correction",
      description:
        "Submit a correction request for a posted transaction. The ledger keeps the original amount until an admin approves the correction.",
      inputSchema: {
        id: z.uuid().describe("Transaction UUID."),
        version: z.number().int().positive().describe("Current transaction version."),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        direction: z.enum(["in", "out"]),
        amount: z.string().describe("Proposed positive IDR decimal string."),
        category: z.string().trim().min(1).max(100),
        trip_id: z.uuid().nullable().optional(),
        title: z.string().max(200).optional(),
        description: z.string().trim().min(1).max(2000),
        reason: z.string().trim().min(1).max(500).describe("Mandatory reason for correction."),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "edit_transaction",
          id: args.id,
          version: args.version,
          timezone: args.timezone,
          data: {
            date: args.date,
            direction: args.direction,
            amount: args.amount,
            category: args.category,
            trip: args.trip_id || "",
            title: args.title || args.description,
            description: args.description,
            reason: args.reason,
          },
        });
        return okTool({
          id,
          message:
            "Koreksi diajukan. Ledger tetap menggunakan nominal lama sampai admin mengonfirmasi.",
        });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "review_transaction_correction",
    {
      title: "Approve or Reject Transaction Correction",
      description: "Admin-only: approve or reject a pending transaction correction request.",
      inputSchema: {
        decision: z.enum(["approve", "reject"]),
        correction_id: z.uuid(),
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
              ? "approve_correction"
              : "reject_correction",
          id: args.correction_id,
          version: args.version,
          timezone: args.timezone,
          data: args.reason ? { reason: args.reason } : {},
        });
        return okTool({
          id,
          message:
            args.decision === "approve"
              ? "Koreksi transaksi disetujui."
              : "Koreksi transaksi ditolak.",
        });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "save_budget",
    {
      title: "Save Trip Budget",
      description:
        "Create or update a Trip budget amount for a specific finance category. (Deleting budgets is restricted to Web UI.)",
      inputSchema: {
        trip_id: z.uuid(),
        category: z.string().trim().min(1).max(100),
        amount: z.string().describe("Non-negative IDR decimal string (e.g. '5000000')."),
        version: z.number().int().positive().optional(),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const id = await exec.runCommand({
          action: "save_budget",
          version: args.version,
          timezone: args.timezone,
          data: {
            trip: args.trip_id,
            category: args.category,
            amount: args.amount,
          },
        });
        return okTool({ id, message: "Budget trip tersimpan." });
      } catch (e) {
        return errTool(e);
      }
    },
  );

  server.registerTool(
    "export_finance_csv",
    {
      title: "Export Finance CSV",
      description:
        "Export filtered finance transactions as a CSV string (logged in Audit Log with source='mcp').",
      inputSchema: {
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        direction: z.enum(["in", "out"]).optional(),
        category: z.string().max(100).optional(),
        trip: z.string().max(50).optional(),
        status: z.enum(["posted", "void", "all"]).optional(),
        search: z.string().max(200).optional(),
        timezone: z.string().optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await exec.exportFinanceCsv(args);
        return okTool(result);
      } catch (e) {
        return errTool(e);
      }
    },
  );
}
