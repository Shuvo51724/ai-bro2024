import { createClient } from "npm:@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return json({ error: "Unauthorized" }, 401);
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: hasRole, error: roleErr } = await admin.rpc("has_role", {
      _user_id: userData.user.id,
      _role: "admin",
    });
    if (roleErr || !hasRole) return json({ error: "Forbidden" }, 403);

    // Per-bucket stats
    const { data: buckets } = await admin
      .from("objects" as any)
      .select("*")
      .limit(0); // placeholder - we use raw rpc-like via storage schema below

    // Use direct SQL via service-role client through PostgREST is not available for storage.objects;
    // instead aggregate by listing each bucket's objects.
    const bucketIds = ["stories", "message-attachments", "avatars"];
    const byBucket: Record<string, { files: number; bytes: number }> = {};
    for (const id of bucketIds) {
      let total = 0;
      let count = 0;
      let offset = 0;
      const limit = 1000;
      // recursive walk via list("", { limit, offset }) won't recurse into folders.
      // Use storage.listBuckets isn't enough; query storage schema via rpc helper.
      // Fallback: query via SQL using rpc.
      const { data, error } = await admin.rpc("admin_bucket_stats" as any, { _bucket: id }).maybeSingle?.() ?? { data: null, error: null } as any;
      if (data && !error) {
        byBucket[id] = { files: Number((data as any).files) || 0, bytes: Number((data as any).bytes) || 0 };
        continue;
      }
      // If RPC not present, use REST query against storage.objects via PostgREST exposed schema (not available).
      // As reliable fallback, paginate list for the bucket.
      // Recursive lister:
      async function walk(prefix: string) {
        const { data: entries, error: e } = await admin.storage.from(id).list(prefix, { limit: 1000 });
        if (e || !entries) return;
        for (const entry of entries) {
          if ((entry as any).id === null || entry.metadata == null) {
            // folder
            const next = prefix ? `${prefix}/${entry.name}` : entry.name;
            await walk(next);
          } else {
            count++;
            total += Number((entry.metadata as any)?.size) || 0;
          }
        }
      }
      await walk("");
      byBucket[id] = { files: count, bytes: total };
    }

    // Message-type breakdown
    const types = ["text", "image", "video", "audio", "file"] as const;
    const messagesByType: Record<string, number> = {};
    for (const t of types) {
      const { count } = await admin
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("message_type", t);
      messagesByType[t] = count ?? 0;
    }
    const { count: storyCount } = await admin
      .from("stories")
      .select("id", { count: "exact", head: true });

    const totalBytes = Object.values(byBucket).reduce((s, b) => s + b.bytes, 0);
    const FREE_LIMIT = 1024 * 1024 * 1024; // 1 GB

    return json({
      buckets: byBucket,
      totalBytes,
      limitBytes: FREE_LIMIT,
      percentUsed: Math.round((totalBytes / FREE_LIMIT) * 1000) / 10,
      messagesByType,
      storyCount: storyCount ?? 0,
    });
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}