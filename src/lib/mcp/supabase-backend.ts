import "server-only";
import { adminClient, dbError } from "@/lib/supabase/server";
import type { Snapshot, Transaction } from "@/lib/model";
import type { McpAuthContext } from "./oauth-utils";
import type { McpBackend } from "./executor";

export function createSupabaseMcpBackend(auth: McpAuthContext): McpBackend {
  const admin = adminClient();

  return {
    async snapshot(view, filters = {}, recordId = null) {
      const { data, error } = await admin.rpc("mcp_snapshot", {
        p_user_id: auth.userId,
        p_client_name: auth.clientName,
        p_view: view,
        p_filters: filters,
        p_record_id: recordId,
      });
      if (error) dbError(error);
      return data as Snapshot;
    },
    async command(command) {
      const { data, error } = await admin.rpc("mcp_command", {
        p_user_id: auth.userId,
        p_client_name: auth.clientName,
        p_command: command,
      });
      if (error) dbError(error);
      return String(data);
    },
    async updateInvitation(invitationId, privileges, version) {
      const { data, error } = await admin.rpc("mcp_update_invitation", {
        p_user_id: auth.userId,
        p_client_name: auth.clientName,
        p_invitation_id: invitationId,
        p_privileges: privileges,
        p_expected_version: version,
      });
      if (error) dbError(error);
      return String(data);
    },
    async insights(mode, filters = {}) {
      const { data, error } = await admin.rpc("mcp_insights", {
        p_user_id: auth.userId,
        p_client_name: auth.clientName,
        p_mode: mode,
        p_filters: filters,
      });
      if (error) dbError(error);
      return data;
    },
    async exportRows(filters = {}) {
      const { data, error } = await admin.rpc("mcp_export", {
        p_user_id: auth.userId,
        p_client_name: auth.clientName,
        p_filters: filters,
      });
      if (error) dbError(error);
      return (data || []) as Transaction[];
    },
    async shareManage(kind, args) {
      const { data, error } = await admin.rpc("mcp_share_manage", {
        p_user_id: auth.userId,
        p_client_name: auth.clientName,
        p_kind: kind,
        p_args: args,
      });
      if (error) dbError(error);
      return (data || {}) as Record<string, unknown>;
    },
  };
}
