import { NextResponse, after } from "next/server";
import { verifiedClient, adminClient, dbError } from "@/lib/supabase/server";
import { body, failure, originCheck } from "@/lib/http";
import { z } from "zod";
import type { Journey, Person, Snapshot, Task } from "@/lib/model";
import { validateContent, money } from "@/lib/domain";
import { parseFilters } from "@/lib/filters";
import { readNoteDocument } from "@/lib/note-document";
import { validTimezone } from "@/lib/time";
import { isEmailConfigured, sendMailOrThrow } from "@/lib/mailer";
import { invitationEmail } from "@/lib/email-templates";
import { enqueueWorkspaceNotifications } from "@/lib/notifications";
export const dynamic = "force-dynamic";
const commandSchema = z.object({
  timezone: z
    .string()
    .max(100)
    .refine((value) => {
      try {
        validTimezone(value);
        return true;
      } catch {
        return false;
      }
    }, "Timezone tidak valid.")
    .default("UTC"),
  action: z.enum([
    "board_move",
    "save_notification_preferences",
    "save_help_access",
    "edit_contact",
    "bulk_action",
    "delete_contacts",
    "delete_docs",
    "delete_budget",
    "save_internal_contacts",
    "create_doc",
    "update_doc",
    "approve_correction",
    "approve_submission",
    "reject_submission",
    "reject_correction",
    "create_journey",
    "update_journey",
    "content",
    "stage",
    "archive",
    "restore",
    "convert",
    "create_task",
    "task_status",
    "update_task",
    "cancel_task",
    "create_transaction",
    "edit_transaction",
    "void_transaction",
    "invite",
    "resend_invite",
    "revoke_invite",
    "update_person",
    "update_invitation",
    "deactivate",
    "save_stage",
    "retire_stage",
    "save_category",
    "save_template",
    "apply_template",
    "trip_view",
    "save_trip_stage",
    "retire_trip_stage",
    "save_budget",
  ]),
  id: z.uuid().optional(),
  version: z.number().int().positive().optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const view = z
      .enum([
        "docs",
        "home",
        "sales",
        "trips",
        "finance",
        "people",
        "configuration",
        "audit",
      ])
      .parse(url.searchParams.get("view") || "home");
    const record_id = url.searchParams.get("id");
    if (record_id) z.uuid().parse(record_id);
    const filters = parseFilters(
      Object.fromEntries(
        [...url.searchParams].filter(([k]) => !["view", "id"].includes(k)),
      ),
    );
    const client = await verifiedClient();
    const { data, error } = await client.rpc("app_snapshot", {
      view_name: view,
      filters,
      record_id: record_id || null,
    });
    if (error) dbError(error);
    return NextResponse.json(data, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    originCheck(request);
    const command = commandSchema.parse(await body(request));
    if (command.action === "board_move")
      z.object({
        board: z.enum(["tasks", "sales", "trips"]),
        column: z.string().min(1).max(100),
        order: z.array(z.uuid()).min(1).max(150),
      })
        .strict()
        .parse(command.data);
    if (command.action === "save_help_access")
      z.object({ public: z.boolean() }).strict().parse(command.data);
    if (command.action === "save_notification_preferences")
      z.object({
        task: z.boolean(),
        journey: z.boolean(),
        finance: z.boolean(),
      })
        .strict()
        .parse(command.data);
    if (command.action === "content") validateContent(command.data || {});
    if (command.action === "edit_contact")
      validateContent({ contacts: [command.data?.contact] });
    if (["delete_contacts", "delete_docs"].includes(command.action))
      z.object({
        records: z
          .array(
            z.object({ id: z.uuid(), version: z.number().int().positive() }),
          )
          .min(1)
          .max(100),
      }).parse(command.data);
    if (command.action === "bulk_action")
      z.object({
        commands: z
          .array(
            z.object({
              action: z.enum([
                "archive",
                "void_transaction",
                "deactivate",
                "revoke_invite",
                "delete_budget",
              ]),
              id: z.uuid().optional(),
              version: z.number().int().positive().optional(),
              data: z.record(z.string(), z.unknown()).optional(),
            }),
          )
          .min(1)
          .max(100),
      }).parse(command.data);
    if (command.action === "save_internal_contacts")
      validateContent({ contacts: command.data?.contacts });
    if (["create_doc", "update_doc"].includes(command.action))
      z.object({
        title: z.string().trim().min(1).max(200),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        category: z.string().trim().min(1).max(100),
        body: z.string().max(250000),
      }).parse(command.data);
    if (["create_transaction", "edit_transaction"].includes(command.action))
      money(command.data?.amount);
    if (["create_doc", "update_doc"].includes(command.action))
      readNoteDocument(command.data!.body as string);
    if (
      command.action === "save_template" &&
      typeof command.data?.content === "string"
    )
      readNoteDocument(command.data.content);
    if (command.action === "save_budget") money(command.data?.amount, false);
    if (
      command.data &&
      "quote" in command.data &&
      command.data.quote !== "" &&
      command.data.quote !== null &&
      command.data.quote !== undefined
    )
      money(command.data.quote, false);
    const client = await verifiedClient();
    const notifyActions = new Set([
      "create_task",
      "update_task",
      "create_journey",
      "update_journey",
      "edit_transaction",
    ]);
    const shouldNotify =
      notifyActions.has(command.action) &&
      isEmailConfigured() &&
      Boolean(process.env.SUPABASE_SECRET_KEY);

    let beforeTask: Task | null = null;
    let beforeJourney: Journey | null = null;
    if (shouldNotify && command.id) {
      try {
        const admin = adminClient();
        if (command.action === "update_task") {
          const prev = await admin
            .from("tasks")
            .select("id, version, assignee, parent, data")
            .eq("id", command.id)
            .maybeSingle();
          if (prev.data) {
            const rowData = (prev.data.data || {}) as Record<string, unknown>;
            beforeTask = {
              id: prev.data.id,
              version: prev.data.version,
              assignee: prev.data.assignee,
              parent: prev.data.parent,
              title: String(rowData.title || ""),
              description: String(rowData.description || ""),
              status: (rowData.status as Task["status"]) || "Assigned",
              due: String(rowData.due || ""),
              context: (rowData.context as Task["context"]) || "internal",
              completed_at: (rowData.completed_at as string | null) || null,
              cancelled_at: (rowData.cancelled_at as string | null) || null,
              created_by: String(rowData.created_by || ""),
              created_at: "",
              updated_at: "",
            };
          }
        } else if (command.action === "update_journey") {
          const prev = await admin
            .from("journeys")
            .select("id, version, kind, data")
            .eq("id", command.id)
            .maybeSingle();
          if (prev.data) {
            const rowData = (prev.data.data || {}) as Record<string, unknown>;
            beforeJourney = {
              id: prev.data.id,
              version: prev.data.version,
              kind: prev.data.kind as Journey["kind"],
              name: String(rowData.name || ""),
              client: String(rowData.client || ""),
              pic: String(rowData.pic || ""),
              people: Array.isArray(rowData.people)
                ? rowData.people.filter((x): x is string => typeof x === "string")
                : [],
              stage: String(rowData.stage || ""),
              lifecycle: (rowData.lifecycle as Journey["lifecycle"]) || "active",
              trip_type: String(rowData.trip_type || ""),
              client_type: String(rowData.client_type || ""),
              start: String(rowData.start || ""),
              end: String(rowData.end || ""),
              guests: null,
              quote: "",
              notes: [],
              contacts: [],
              days: [],
              source_lead: null,
              converted_trip: null,
              archived_at: null,
              lost_reason: "",
              created_at: "",
              updated_at: "",
            };
          }
        }
      } catch (err) {
        console.error(
          "[notifications] Gagal membaca state sebelumnya:",
          err instanceof Error ? err.message : String(err),
        );
      }
    }

    const { data, error } =
      command.action === "update_invitation"
        ? await client.rpc("update_invitation", {
            invitation_id: command.id,
            requested_privileges: command.data?.privileges,
            expected_version: command.version,
          })
        : await client.rpc("app_command", { command });
    if (error) dbError(error);

    if (shouldNotify && typeof data === "string") {
      const authUser = await client.auth.getUser();
      const actorId = authUser.data.user?.id || "";
      const appUrl = (
        process.env.APP_URL || new URL(request.url).origin
      ).replace(/\/+$/, "");
      if (actorId) {
        after(async () => {
          try {
            const admin = adminClient();
            const actorRow = await admin
              .from("memberships")
              .select("id, workspace_id")
              .eq("id", actorId)
              .maybeSingle();
            if (!actorRow.data) return;
            const workspaceId = actorRow.data.workspace_id as string;
            const targetIds = new Set<string>([actorId]);
            if (command.action === "create_task" || command.action === "update_task") {
              if (typeof command.data?.assignee === "string" && command.data.assignee) {
                targetIds.add(command.data.assignee);
              }
              if (beforeTask?.assignee) targetIds.add(beforeTask.assignee);
            } else if (
              command.action === "create_journey" ||
              command.action === "update_journey"
            ) {
              if (typeof command.data?.pic === "string" && command.data.pic) {
                targetIds.add(command.data.pic);
              }
              if (Array.isArray(command.data?.people)) {
                for (const id of command.data.people) {
                  if (typeof id === "string" && id) targetIds.add(id);
                }
              }
            }

            const membersQuery = admin
              .from("memberships")
              .select("id, version, name, email, role, status, privileges")
              .eq("workspace_id", workspaceId);
            const membersRes =
              command.action === "edit_transaction"
                ? await membersQuery.or(`role.eq.admin,id.eq.${actorId}`)
                : await membersQuery.in("id", [...targetIds]);
            const people = ((membersRes.data || []) as Person[]).map((p) => ({
              ...p,
            }));
            const actor = people.find((p) => p.id === actorId);
            if (!actor) return;

            let parentJourney: Journey | null = null;
            const parentId =
              typeof command.data?.parent === "string"
                ? command.data.parent
                : beforeTask?.parent || null;
            if (
              (command.action === "create_task" ||
                command.action === "update_task") &&
              parentId
            ) {
              const parentRes = await admin
                .from("journeys")
                .select("id, kind, data")
                .eq("id", parentId)
                .maybeSingle();
              if (parentRes.data) {
                const pd = (parentRes.data.data || {}) as Record<string, unknown>;
                parentJourney = {
                  id: parentRes.data.id,
                  version: 1,
                  kind: parentRes.data.kind as Journey["kind"],
                  name: String(pd.name || ""),
                  client: String(pd.client || ""),
                  pic: String(pd.pic || ""),
                  people: Array.isArray(pd.people) ? pd.people : [],
                  stage: String(pd.stage || ""),
                  lifecycle: "active",
                  trip_type: "",
                  client_type: "",
                  start: "",
                  end: "",
                  guests: null,
                  quote: "",
                  notes: [],
                  contacts: [],
                  days: [],
                  source_lead: null,
                  converted_trip: null,
                  archived_at: null,
                  lost_reason: "",
                  created_at: "",
                  updated_at: "",
                };
              }
            }

            let afterJourney: Journey | null = null;
            if (
              command.action === "create_journey" ||
              command.action === "update_journey"
            ) {
              const jRes = await admin
                .from("journeys")
                .select("id, version, kind, data")
                .eq("id", data)
                .maybeSingle();
              if (jRes.data) {
                const jd = (jRes.data.data || {}) as Record<string, unknown>;
                afterJourney = {
                  id: jRes.data.id,
                  version: jRes.data.version,
                  kind: jRes.data.kind as Journey["kind"],
                  name: String(jd.name || ""),
                  client: String(jd.client || ""),
                  pic: String(jd.pic || ""),
                  people: Array.isArray(jd.people)
                    ? jd.people.filter((x): x is string => typeof x === "string")
                    : [],
                  stage: String(jd.stage || ""),
                  lifecycle: (jd.lifecycle as Journey["lifecycle"]) || "active",
                  trip_type: String(jd.trip_type || ""),
                  client_type: String(jd.client_type || ""),
                  start: String(jd.start || ""),
                  end: String(jd.end || ""),
                  guests: null,
                  quote: "",
                  notes: [],
                  contacts: [],
                  days: [],
                  source_lead: null,
                  converted_trip: null,
                  archived_at: null,
                  lost_reason: "",
                  created_at: "",
                  updated_at: "",
                };
              }
            }

            await enqueueWorkspaceNotifications({
              workspaceId,
              action: command.action,
              recordId: data,
              actor,
              people,
              appUrl,
              commandData: command.data,
              beforeTask,
              beforeJourney,
              afterJourney,
              parentJourney,
            });
          } catch (err) {
            console.error(
              "[notifications] Gagal memproses notifikasi email:",
              err instanceof Error ? err.message : String(err),
            );
          }
        });
      }
    }
    if (command.action === "invite" || command.action === "resend_invite") {
      const snapshot = await client.rpc("app_snapshot", {
        view_name: "people",
        filters: {},
      });
      if (snapshot.error) dbError(snapshot.error);
      const invitation = (snapshot.data as Snapshot).invitations.find(
        (i) => i.id === data,
      );
      if (!invitation) throw new Error("Invitation not found");
      if (
        !process.env.SUPABASE_SECRET_KEY ||
        process.env.INVITATION_DELIVERY !== "email"
      ) {
        const delivery = await client.functions.invoke("send-invitation", {
          body: {
            invitation_id: invitation.id,
            generation_id: invitation.generation,
            delivery:
              process.env.INVITATION_DELIVERY === "email" ? "email" : "manual",
          },
        });
        if (delivery.error)
          return NextResponse.json({
            id: data,
            sent: false,
            message:
              "Invitation tersimpan. Link belum tersedia; periksa daftar invitation lalu Generate ulang.",
          });
        return NextResponse.json(delivery.data);
      }
      let providerId: string | null = null;
      let sent = false;
      try {
        const admin = adminClient();
        const appUrl = (
          process.env.APP_URL || new URL(request.url).origin
        ).replace(/\/+$/, "");
        const redirect = `${appUrl}/auth/callback?flow=invitation&generation=${invitation.generation}`;
        const existing =
          invitation.provider_user ||
          (snapshot.data as Snapshot).people.find(
            (p) => p.email === invitation.email && p.status === "deactivated",
          )?.id;
        if (isEmailConfigured()) {
          const linkType = existing ? "recovery" : "invite";
          const linkRes = await admin.auth.admin.generateLink({
            type: linkType,
            email: invitation.email,
            options: { redirectTo: redirect },
          });
          if (linkRes.error) throw linkRes.error;
          providerId = linkRes.data.user.id;
          const activationUrl = `${redirect}&token_hash=${encodeURIComponent(linkRes.data.properties.hashed_token)}&type=${linkType}`;
          const mail = invitationEmail({
            appUrl,
            recipientName: invitation.name,
            inviterName: (snapshot.data as Snapshot).user.name || "Admin travelOS",
            activationUrl,
          });
          await sendMailOrThrow({
            to: invitation.email,
            ...mail,
          });
        } else if (existing) {
          const reset = await admin.auth.resetPasswordForEmail(
            invitation.email,
            { redirectTo: redirect },
          );
          if (reset.error) throw reset.error;
          providerId = existing;
        } else {
          const res = await admin.auth.admin.inviteUserByEmail(
            invitation.email,
            { redirectTo: redirect },
          );
          if (res.error) throw res.error;
          providerId = res.data.user.id;
        }
        const saved = await admin.rpc("invitation_delivery", {
          invitation_id: invitation.id,
          generation_id: invitation.generation,
          provider_id: providerId,
          delivery_status: "sent",
        });
        if (saved.error) throw saved.error;
        sent = true;
      } catch (err) {
        console.error(
          "[invitation] Gagal mengirim email undangan:",
          err instanceof Error ? err.message : String(err),
        );
        try {
          await adminClient().rpc("invitation_delivery", {
            invitation_id: invitation.id,
            generation_id: invitation.generation,
            provider_id: providerId,
            delivery_status: "failed",
          });
        } catch {
          /* Remains pending, retryable; never reports sent. */
        }
      }
      return NextResponse.json({
        id: data,
        message: sent
          ? "Invitation diterima provider email."
          : "Invitation tersimpan; pengiriman gagal. Periksa konfigurasi email, lalu Resend.",
        sent,
      });
    }
    return NextResponse.json({
      id: data,
      message:
        command.action === "edit_transaction"
          ? "Koreksi diajukan. Ledger tetap menggunakan nominal lama sampai admin mengonfirmasi."
          : "Perubahan tersimpan.",
    });
  } catch (e) {
    return failure(e);
  }
}
