import type { Journey, Person, Task } from "./model";
import { adminClient } from "./supabase/server";
import { isEmailConfigured, sendMailOrThrow } from "./mailer";
import {
  digestEmail,
  financeCorrectionEmail,
  journeyAssignedEmail,
  taskAssignedEmail,
  taskReassignedInEmail,
  taskReassignedOutEmail,
  type DigestItem,
  type EmailContent,
} from "./email-templates";
import { moneyLabel } from "./format";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  normalizeNotificationPreferences,
  type EmailNotificationPreferences,
  type NotificationCategory,
} from "./notification-prefs";

export {
  DEFAULT_NOTIFICATION_PREFERENCES,
  normalizeNotificationPreferences,
  type EmailNotificationPreferences,
  type NotificationCategory,
};

export const NOTIFICATION_DELAY_MS = 10 * 60 * 1000;

export type NotificationEventKey =
  | "task_assigned"
  | "task_reassigned_in"
  | "task_reassigned_out"
  | "journey_assigned"
  | "finance_correction";

export interface OutboxPayload {
  actorName: string;
  title: string;
  due?: string;
  contextLabel?: string;
  newAssigneeName?: string;
  kind?: "lead" | "trip";
  clientName?: string;
  roleLabel?: "PIC" | "Anggota tim";
  amount?: string;
  category?: string;
  reason?: string;
  targetPath: string;
}

export interface NotificationContext {
  workspaceId: string;
  action: string;
  recordId: string;
  actor: Person;
  people: Person[];
  appUrl: string;
  commandData?: Record<string, unknown>;
  beforeTask?: Task | null;
  beforeJourney?: Journey | null;
  afterJourney?: Journey | null;
  parentJourney?: Journey | null;
}

interface QueuedOutboxRow {
  workspace_id: string;
  recipient_id: string;
  category: NotificationCategory;
  event_key: NotificationEventKey;
  dedupe_key: string | null;
  payload: OutboxPayload;
  send_after: string;
}

interface StoredOutboxRow {
  id: string;
  workspace_id: string;
  recipient_id: string;
  category: NotificationCategory;
  event_key: NotificationEventKey;
  dedupe_key: string | null;
  payload: OutboxPayload;
  attempts: number;
}

function activePersonById(
  people: Person[],
  id: string | null | undefined,
): Person | null {
  if (!id) return null;
  return (
    people.find((p) => p.id === id && p.status === "active" && !!p.email) ||
    null
  );
}

function personName(people: Person[], id: string | null | undefined): string {
  if (!id) return "Anggota tim";
  return people.find((p) => p.id === id)?.name || "Anggota tim";
}

function taskTargetPath(
  context: string | undefined,
  parentId: string | null | undefined,
): string {
  if (context === "lead" && parentId) return `/sales/${parentId}`;
  if (context === "trip" && parentId) return `/trips/${parentId}`;
  return "/home";
}

export function renderSingleOutboxEmail(
  row: StoredOutboxRow,
  recipientName: string,
  appUrl: string,
): EmailContent {
  const baseUrl = appUrl.replace(/\/+$/, "");
  const p = row.payload;
  const targetUrl = `${baseUrl}${p.targetPath.startsWith("/") ? p.targetPath : `/${p.targetPath}`}`;

  if (row.event_key === "task_assigned") {
    return taskAssignedEmail({
      appUrl: baseUrl,
      recipientName,
      actorName: p.actorName,
      taskTitle: p.title,
      due: p.due,
      contextLabel: p.contextLabel,
      targetUrl,
    });
  }
  if (row.event_key === "task_reassigned_in") {
    return taskReassignedInEmail({
      appUrl: baseUrl,
      recipientName,
      actorName: p.actorName,
      taskTitle: p.title,
      due: p.due,
      contextLabel: p.contextLabel,
      targetUrl,
    });
  }
  if (row.event_key === "task_reassigned_out") {
    return taskReassignedOutEmail({
      appUrl: baseUrl,
      recipientName,
      actorName: p.actorName,
      newAssigneeName: p.newAssigneeName || "Anggota tim",
      taskTitle: p.title,
      contextLabel: p.contextLabel,
      targetUrl,
    });
  }
  if (row.event_key === "journey_assigned") {
    return journeyAssignedEmail({
      appUrl: baseUrl,
      recipientName,
      actorName: p.actorName,
      kind: p.kind === "trip" ? "trip" : "lead",
      journeyName: p.title,
      clientName: p.clientName,
      roleLabel: p.roleLabel === "PIC" ? "PIC" : "Anggota tim",
      targetUrl,
    });
  }
  return financeCorrectionEmail({
    appUrl: baseUrl,
    recipientName,
    actorName: p.actorName,
    transactionTitle: p.title,
    amount: p.amount || "-",
    category: p.category || "-",
    reason: p.reason || "-",
    targetUrl,
  });
}

export function toDigestItem(row: StoredOutboxRow, appUrl: string): DigestItem {
  const baseUrl = appUrl.replace(/\/+$/, "");
  const p = row.payload;
  const url = `${baseUrl}${p.targetPath.startsWith("/") ? p.targetPath : `/${p.targetPath}`}`;

  if (row.event_key === "task_assigned") {
    const parts = [`Ditugaskan oleh ${p.actorName}`];
    if (p.due) parts.push(`Deadline ${p.due}`);
    if (p.contextLabel) parts.push(p.contextLabel);
    return { badge: "Tugas baru", title: p.title, meta: parts.join(" · "), url };
  }
  if (row.event_key === "task_reassigned_in") {
    const parts = [`Dipindahkan oleh ${p.actorName}`];
    if (p.due) parts.push(`Deadline ${p.due}`);
    if (p.contextLabel) parts.push(p.contextLabel);
    return {
      badge: "Tugas dipindahkan",
      title: p.title,
      meta: parts.join(" · "),
      url,
    };
  }
  if (row.event_key === "task_reassigned_out") {
    return {
      badge: "Tugas dialihkan",
      title: p.title,
      meta: `Dialihkan ke ${p.newAssigneeName || "anggota lain"} oleh ${p.actorName}`,
      url,
    };
  }
  if (row.event_key === "journey_assigned") {
    const kindLabel = p.kind === "trip" ? "Trip" : "Lead";
    const parts = [
      `Sebagai ${p.roleLabel || "Anggota tim"}`,
      `oleh ${p.actorName}`,
    ];
    if (p.clientName) parts.push(`Klien ${p.clientName}`);
    return {
      badge: `${kindLabel} · ${p.roleLabel || "Tim"}`,
      title: p.title,
      meta: parts.join(" · "),
      url,
    };
  }
  return {
    badge: "Koreksi Finance",
    title: p.title,
    meta: `${p.amount || "-"} · ${p.category || "-"} · Diajukan ${p.actorName}`,
    url,
  };
}

export async function enqueueWorkspaceNotifications(
  ctx: NotificationContext,
): Promise<void> {
  if (!isEmailConfigured()) return;

  const admin = adminClient();
  const d = ctx.commandData || {};
  const sendAfter = new Date(Date.now() + NOTIFICATION_DELAY_MS).toISOString();
  const rows: QueuedOutboxRow[] = [];

  if (ctx.action === "create_task") {
    const assigneeId = typeof d.assignee === "string" ? d.assignee : "";
    const assignee = activePersonById(ctx.people, assigneeId);
    if (assignee && assignee.id !== ctx.actor.id) {
      rows.push({
        workspace_id: ctx.workspaceId,
        recipient_id: assignee.id,
        category: "task",
        event_key: "task_assigned",
        dedupe_key: `task:${ctx.recordId}`,
        payload: {
          actorName: ctx.actor.name,
          title: String(d.title || "Tugas baru"),
          due: typeof d.due === "string" ? d.due : "",
          contextLabel: ctx.parentJourney?.name,
          targetPath: taskTargetPath(
            typeof d.context === "string" ? d.context : "internal",
            typeof d.parent === "string" ? d.parent : null,
          ),
        },
        send_after: sendAfter,
      });
    }
  } else if (ctx.action === "update_task" && ctx.beforeTask) {
    const newAssigneeId =
      typeof d.assignee === "string" ? d.assignee : ctx.beforeTask.assignee;
    const oldAssigneeId = ctx.beforeTask.assignee;

    if (newAssigneeId && newAssigneeId !== oldAssigneeId) {
      const title = String(d.title || ctx.beforeTask.title);
      const due = typeof d.due === "string" ? d.due : ctx.beforeTask.due;
      const context =
        typeof d.context === "string" ? d.context : ctx.beforeTask.context;
      const parentId =
        typeof d.parent === "string" ? d.parent : ctx.beforeTask.parent;
      const targetPath = taskTargetPath(context, parentId);
      const dedupeKey = `task:${ctx.recordId}`;

      // If old assignee still has an unsent assignment queued in the 10-min window,
      // cancel it cleanly so they never get two contradictory emails.
      let cancelledUnsentForOld = false;
      if (oldAssigneeId) {
        const deleted = await admin
          .from("notification_outbox")
          .delete()
          .eq("dedupe_key", dedupeKey)
          .eq("recipient_id", oldAssigneeId)
          .is("sent_at", null)
          .select("id");
        if (!deleted.error && (deleted.data?.length || 0) > 0) {
          cancelledUnsentForOld = true;
        }
      }

      const newAssignee = activePersonById(ctx.people, newAssigneeId);
      if (newAssignee && newAssignee.id !== ctx.actor.id) {
        rows.push({
          workspace_id: ctx.workspaceId,
          recipient_id: newAssignee.id,
          category: "task",
          event_key: "task_reassigned_in",
          dedupe_key: dedupeKey,
          payload: {
            actorName: ctx.actor.name,
            title,
            due,
            contextLabel: ctx.parentJourney?.name,
            targetPath,
          },
          send_after: sendAfter,
        });
      }

      const oldAssignee = activePersonById(ctx.people, oldAssigneeId);
      if (
        oldAssignee &&
        oldAssignee.id !== ctx.actor.id &&
        !cancelledUnsentForOld
      ) {
        rows.push({
          workspace_id: ctx.workspaceId,
          recipient_id: oldAssignee.id,
          category: "task",
          event_key: "task_reassigned_out",
          dedupe_key: `${dedupeKey}:out`,
          payload: {
            actorName: ctx.actor.name,
            title,
            newAssigneeName: personName(ctx.people, newAssigneeId),
            contextLabel: ctx.parentJourney?.name,
            targetPath,
          },
          send_after: sendAfter,
        });
      }
    }
  } else if (
    ctx.action === "create_journey" ||
    ctx.action === "update_journey"
  ) {
    const kind: "lead" | "trip" =
      ctx.afterJourney?.kind ||
      ctx.beforeJourney?.kind ||
      (d.kind === "trip" ? "trip" : "lead");
    const journeyName = String(
      d.name ||
        ctx.afterJourney?.name ||
        ctx.beforeJourney?.name ||
        "Perjalanan",
    );
    const clientName = String(
      d.client || ctx.afterJourney?.client || ctx.beforeJourney?.client || "",
    );
    const newPic =
      typeof d.pic === "string"
        ? d.pic
        : ctx.afterJourney?.pic || ctx.beforeJourney?.pic || "";
    const newPeople = Array.isArray(d.people)
      ? d.people.filter((x): x is string => typeof x === "string")
      : ctx.afterJourney?.people || [];

    const prevPic = ctx.beforeJourney?.pic || "";
    const prevPeople = new Set(ctx.beforeJourney?.people || []);
    const targetPath = `/${kind === "lead" ? "sales" : "trips"}/${ctx.recordId}`;
    const notified = new Set<string>();

    if (
      newPic &&
      newPic !== ctx.actor.id &&
      (ctx.action === "create_journey" || newPic !== prevPic)
    ) {
      const picPerson = activePersonById(ctx.people, newPic);
      if (picPerson) {
        notified.add(picPerson.id);
        rows.push({
          workspace_id: ctx.workspaceId,
          recipient_id: picPerson.id,
          category: "journey",
          event_key: "journey_assigned",
          dedupe_key: `journey:${ctx.recordId}`,
          payload: {
            actorName: ctx.actor.name,
            title: journeyName,
            kind,
            clientName,
            roleLabel: "PIC",
            targetPath,
          },
          send_after: sendAfter,
        });
      }
    }

    for (const memberId of newPeople) {
      if (
        !memberId ||
        memberId === ctx.actor.id ||
        notified.has(memberId) ||
        (ctx.action === "update_journey" && prevPeople.has(memberId))
      ) {
        continue;
      }
      const member = activePersonById(ctx.people, memberId);
      if (!member) continue;
      notified.add(member.id);
      rows.push({
        workspace_id: ctx.workspaceId,
        recipient_id: member.id,
        category: "journey",
        event_key: "journey_assigned",
        dedupe_key: `journey:${ctx.recordId}`,
        payload: {
          actorName: ctx.actor.name,
          title: journeyName,
          kind,
          clientName,
          roleLabel: "Anggota tim",
          targetPath,
        },
        send_after: sendAfter,
      });
    }
  } else if (ctx.action === "edit_transaction") {
    const admins = ctx.people.filter(
      (p) =>
        p.role === "admin" &&
        p.status === "active" &&
        !!p.email &&
        p.id !== ctx.actor.id,
    );
    const title = String(d.title || d.description || "Transaksi Finance");
    const amountFormatted = moneyLabel(String(d.amount ?? "0"));
    const category = String(d.category || "-");
    const reason = String(d.reason || "-");

    for (const adminPerson of admins) {
      rows.push({
        workspace_id: ctx.workspaceId,
        recipient_id: adminPerson.id,
        category: "finance",
        event_key: "finance_correction",
        dedupe_key: `finance:${ctx.recordId}`,
        payload: {
          actorName: ctx.actor.name,
          title,
          amount: amountFormatted,
          category,
          reason,
          targetPath: "/finance",
        },
        send_after: sendAfter,
      });
    }
  }

  if (rows.length === 0) return;

  const insertRes = await admin.from("notification_outbox").insert(rows);
  if (insertRes.error) {
    console.error(
      "[notifications] Gagal menyimpan antrean outbox:",
      insertRes.error.message,
    );
    return;
  }

  const cronSecret = process.env.CRON_SECRET?.trim() || "";
  if (cronSecret) {
    const endpoint = `${ctx.appUrl.replace(/\/+$/, "")}/api/cron/notifications`;
    const armRes = await admin.rpc("arm_notification_flush", {
      p_endpoint: endpoint,
      p_secret: cronSecret,
    });
    if (armRes.error) {
      console.error(
        "[notifications] Gagal mengaktifkan cron flush:",
        armRes.error.message,
      );
    }
  }
}

export async function flushNotificationOutbox(appUrl: string): Promise<{
  flushedRows: number;
  emailsSent: number;
  failedRecipients: number;
}> {
  if (!isEmailConfigured()) {
    return { flushedRows: 0, emailsSent: 0, failedRecipients: 0 };
  }

  const admin = adminClient();
  const nowIso = new Date().toISOString();
  const staleLockIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  const dueRes = await admin
    .from("notification_outbox")
    .select(
      "id, workspace_id, recipient_id, category, event_key, dedupe_key, payload, attempts",
    )
    .is("sent_at", null)
    .lt("attempts", 3)
    .lte("send_after", nowIso)
    .or(`locked_at.is.null,locked_at.lt.${staleLockIso}`)
    .order("created_at", { ascending: true })
    .limit(200);

  if (dueRes.error) {
    throw new Error(dueRes.error.message);
  }

  const dueRows = (dueRes.data || []) as StoredOutboxRow[];
  if (dueRows.length === 0) {
    await admin.rpc("disarm_notification_flush_if_empty");
    return { flushedRows: 0, emailsSent: 0, failedRecipients: 0 };
  }

  const allIds = dueRows.map((r) => r.id);
  await admin
    .from("notification_outbox")
    .update({ locked_at: nowIso })
    .in("id", allIds);

  const recipientIds = [...new Set(dueRows.map((r) => r.recipient_id))];
  const [membersRes, prefsRes] = await Promise.all([
    admin
      .from("memberships")
      .select("id, name, email, status, role")
      .in("id", recipientIds),
    admin
      .from("user_preferences")
      .select("user_id, email_notifications")
      .in("user_id", recipientIds),
  ]);

  const memberMap = new Map<
    string,
    { id: string; name: string; email: string; status: string; role: string }
  >();
  for (const m of membersRes.data || []) {
    memberMap.set(m.id as string, {
      id: m.id as string,
      name: String(m.name || ""),
      email: String(m.email || ""),
      status: String(m.status || ""),
      role: String(m.role || ""),
    });
  }

  const prefsMap = new Map<string, EmailNotificationPreferences>();
  for (const p of prefsRes.data || []) {
    prefsMap.set(
      p.user_id as string,
      normalizeNotificationPreferences(p.email_notifications),
    );
  }

  const byRecipient = new Map<string, StoredOutboxRow[]>();
  const skippedIds: string[] = [];

  for (const row of dueRows) {
    const member = memberMap.get(row.recipient_id);
    const prefs =
      prefsMap.get(row.recipient_id) || DEFAULT_NOTIFICATION_PREFERENCES;
    if (
      !member ||
      member.status !== "active" ||
      !member.email ||
      prefs[row.category] === false
    ) {
      skippedIds.push(row.id);
      continue;
    }
    const list = byRecipient.get(row.recipient_id) || [];
    list.push(row);
    byRecipient.set(row.recipient_id, list);
  }

  if (skippedIds.length > 0) {
    await admin
      .from("notification_outbox")
      .update({ sent_at: new Date().toISOString(), locked_at: null })
      .in("id", skippedIds);
  }

  let emailsSent = 0;
  let failedRecipients = 0;
  let flushedRows = skippedIds.length;

  for (const [recipientId, items] of byRecipient.entries()) {
    const member = memberMap.get(recipientId)!;
    const itemIds = items.map((i) => i.id);
    try {
      let mail: EmailContent;
      if (items.length === 1) {
        mail = renderSingleOutboxEmail(items[0], member.name, appUrl);
      } else {
        const categories = new Set(items.map((i) => i.category));
        const allSameCategory =
          categories.size === 1 ? [...categories][0] : null;
        mail = digestEmail({
          appUrl,
          recipientName: member.name,
          items: items.map((i) => toDigestItem(i, appUrl)),
          allSameCategory,
        });
      }

      await sendMailOrThrow({
        to: member.email,
        ...mail,
      });

      await admin
        .from("notification_outbox")
        .update({ sent_at: new Date().toISOString(), locked_at: null })
        .in("id", itemIds);

      emailsSent += 1;
      flushedRows += itemIds.length;
    } catch (err) {
      failedRecipients += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.error("[notifications] Gagal mengirim batch ke penerima:", {
        recipientId,
        count: items.length,
        error: message,
      });
      await Promise.all(
        items.map((item) =>
          admin
            .from("notification_outbox")
            .update({
              attempts: item.attempts + 1,
              last_error: message.slice(0, 500),
              locked_at: null,
            })
            .eq("id", item.id),
        ),
      );
    }
  }

  await admin.rpc("disarm_notification_flush_if_empty");

  return { flushedRows, emailsSent, failedRecipients };
}
