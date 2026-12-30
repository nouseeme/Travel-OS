import { NextResponse } from "next/server";
import { z } from "zod";
import { verifiedClient, dbError } from "@/lib/supabase/server";
import { body, failure, originCheck } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const client = await verifiedClient();
    const { data, error } = await client.rpc("list_oauth_connections");
    if (error) dbError(error);
    return NextResponse.json(
      { connections: Array.isArray(data) ? data : [] },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return failure(e);
  }
}

export async function DELETE(request: Request) {
  try {
    originCheck(request);
    const { id } = z.object({ id: z.uuid() }).parse(await body(request));
    const client = await verifiedClient();
    const { data, error } = await client.rpc("revoke_oauth_connection", {
      p_token_id: id,
    });
    if (error) dbError(error);
    return NextResponse.json(
      { revoked: Boolean(data) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return failure(e);
  }
}
