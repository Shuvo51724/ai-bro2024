import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { createRemoteJWKSet, jwtVerify } from "https://esm.sh/jose@5.9.6";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const JWKS_RAW = Deno.env.get("SUPABASE_JWKS")!;

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
let staticJwks: any = null;
try {
  staticJwks = JSON.parse(JWKS_RAW);
} catch {
  jwks = createRemoteJWKSet(new URL(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`));
}

async function verifyJwt(token: string): Promise<string | null> {
  try {
    if (staticJwks) {
      const { importJWK } = await import("https://esm.sh/jose@5.9.6");
      for (const key of staticJwks.keys || []) {
        try {
          const k = await importJWK(key, key.alg || "RS256");
          const { payload } = await jwtVerify(token, k);
          return (payload.sub as string) || null;
        } catch { /* try next */ }
      }
      return null;
    }
    const { payload } = await jwtVerify(token, jwks!);
    return (payload.sub as string) || null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) {
      return new Response(JSON.stringify({ error: "Missing auth" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const callerId = await verifyJwt(token);
    if (!callerId) {
      return new Response(JSON.stringify({ error: "Invalid token" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const targetUserId: string | undefined = body?.target_user_id;
    const confirmUsername: string | undefined = body?.confirm_username;
    if (!targetUserId || typeof targetUserId !== "string" || !confirmUsername) {
      return new Response(JSON.stringify({ error: "target_user_id and confirm_username required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // Verify caller is admin
    const { data: isAdmin, error: roleErr } = await admin.rpc("has_role", {
      _user_id: callerId, _role: "admin",
    });
    if (roleErr || !isAdmin) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (targetUserId === callerId) {
      return new Response(JSON.stringify({ error: "You cannot delete your own admin account from here." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Verify target profile + username
    const { data: targetProfile, error: profErr } = await admin
      .from("profiles")
      .select("user_id, username, avatar_url")
      .eq("user_id", targetUserId)
      .maybeSingle();
    if (profErr || !targetProfile) {
      return new Response(JSON.stringify({ error: "User not found" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (targetProfile.username !== confirmUsername) {
      return new Response(JSON.stringify({ error: "Username confirmation does not match" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const counts: Record<string, number> = {};

    // ---- 1. Storage cleanup ----
    // Avatar
    try {
      if (targetProfile.avatar_url) {
        const m = targetProfile.avatar_url.match(/\/avatars\/(.+)$/);
        if (m) await admin.storage.from("avatars").remove([m[1]]);
      }
    } catch { /* ignore */ }

    // Stories media
    const { data: userStories } = await admin
      .from("stories").select("id, media_url").eq("user_id", targetUserId);
    const storyPaths: string[] = [];
    for (const s of userStories || []) {
      const m = (s.media_url as string)?.match(/\/stories\/(.+)$/);
      if (m) storyPaths.push(m[1]);
    }
    if (storyPaths.length) {
      await admin.storage.from("stories").remove(storyPaths);
    }

    // Message attachments
    const { data: userMsgs } = await admin
      .from("messages").select("id, file_url").eq("sender_id", targetUserId);
    const attachPaths: string[] = [];
    for (const m of userMsgs || []) {
      if (!m.file_url) continue;
      const match = (m.file_url as string).match(/\/message-attachments\/(.+)$/);
      if (match) attachPaths.push(match[1]);
    }
    if (attachPaths.length) {
      // batch by 100
      for (let i = 0; i < attachPaths.length; i += 100) {
        await admin.storage.from("message-attachments").remove(attachPaths.slice(i, i + 100));
      }
    }

    // ---- 2. DB rows ----
    const userMsgIds = (userMsgs || []).map((m: any) => m.id);

    // seen / reactions / deletions tied to their messages OR by them
    if (userMsgIds.length) {
      const r1 = await admin.from("message_seen_by").delete().in("message_id", userMsgIds);
      counts.seen_msgs = r1.count ?? 0;
      const r2 = await admin.from("message_reactions").delete().in("message_id", userMsgIds);
      counts.reactions_msgs = r2.count ?? 0;
      const r3 = await admin.from("message_deletions").delete().in("message_id", userMsgIds);
      counts.deletions_msgs = r3.count ?? 0;
    }
    await admin.from("message_seen_by").delete().eq("user_id", targetUserId);
    await admin.from("message_reactions").delete().eq("user_id", targetUserId);
    await admin.from("message_deletions").delete().eq("user_id", targetUserId);

    // story_views
    await admin.from("story_views").delete().eq("viewer_id", targetUserId);
    if ((userStories || []).length) {
      await admin.from("story_views").delete().in("story_id", (userStories || []).map((s: any) => s.id));
    }

    // stories
    const rs = await admin.from("stories").delete().eq("user_id", targetUserId);
    counts.stories = rs.count ?? 0;

    // messages
    const rm = await admin.from("messages").delete().eq("sender_id", targetUserId);
    counts.messages = rm.count ?? 0;

    // contacts (both sides)
    await admin.from("contacts").delete().eq("user_id", targetUserId);
    await admin.from("contacts").delete().eq("contact_id", targetUserId);

    // conversation participants
    await admin.from("conversation_participants").delete().eq("user_id", targetUserId);

    // notification prefs
    await admin.from("notification_preferences").delete().eq("user_id", targetUserId);

    // user_roles
    await admin.from("user_roles").delete().eq("user_id", targetUserId);

    // profiles
    const rp = await admin.from("profiles").delete().eq("user_id", targetUserId);
    counts.profiles = rp.count ?? 0;

    // ---- 3. Auth user ----
    const { error: authErr } = await admin.auth.admin.deleteUser(targetUserId);
    if (authErr) {
      return new Response(JSON.stringify({ error: `Auth delete failed: ${authErr.message}`, counts }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ deleted: true, counts }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});