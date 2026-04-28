import { createClient } from "npm:@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;

type Category =
  | "text"
  | "image"
  | "video"
  | "voice"
  | "story"
  | "attachments_all"
  | "orphans";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) return json({ error: "Unauthorized" }, 401);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: hasRole, error: roleErr } = await admin.rpc("has_role", {
      _user_id: userData.user.id,
      _role: "admin",
    });
    if (roleErr || !hasRole) return json({ error: "Forbidden" }, 403);

    const body = await req.json().catch(() => ({}));
    const category = body.category as Category;
    const confirmation = body.confirmation_text;
    if (confirmation !== "DELETE") {
      return json({ error: 'Type "DELETE" to confirm' }, 400);
    }

    let deletedRows = 0;
    let deletedFiles = 0;

    switch (category) {
      case "text": {
        const { count } = await admin
          .from("messages")
          .delete({ count: "exact" })
          .eq("message_type", "text");
        deletedRows = count ?? 0;
        break;
      }
      case "image":
      case "video":
      case "voice": {
        const dbType = category === "voice" ? "audio" : category;
        const { data: rows } = await admin
          .from("messages")
          .select("id, file_url")
          .eq("message_type", dbType);
        if (rows?.length) {
          const paths = rows
            .map((r) => extractPath("message-attachments", r.file_url))
            .filter((p): p is string => !!p);
          deletedFiles = await removeBatch(admin, "message-attachments", paths);
          const { count } = await admin
            .from("messages")
            .delete({ count: "exact" })
            .in("id", rows.map((r) => r.id));
          deletedRows = count ?? 0;
        }
        break;
      }
      case "story": {
        const { data: rows } = await admin
          .from("stories")
          .select("id, media_url");
        if (rows?.length) {
          const paths = rows
            .map((r) => extractPath("stories", r.media_url))
            .filter((p): p is string => !!p);
          deletedFiles = await removeBatch(admin, "stories", paths);
          const { count } = await admin
            .from("stories")
            .delete({ count: "exact" })
            .in("id", rows.map((r) => r.id));
          deletedRows = count ?? 0;
        }
        break;
      }
      case "attachments_all": {
        const all = await listAll(admin, "message-attachments");
        deletedFiles = await removeBatch(admin, "message-attachments", all);
        break;
      }
      case "orphans": {
        // remove storage objects not referenced anywhere
        const storyRefs = new Set<string>();
        (await admin.from("stories").select("media_url")).data?.forEach(
          (r: any) => {
            const p = extractPath("stories", r.media_url);
            if (p) storyRefs.add(p);
          },
        );
        const attRefs = new Set<string>();
        (
          await admin
            .from("messages")
            .select("file_url")
            .not("file_url", "is", null)
        ).data?.forEach((r: any) => {
          const p = extractPath("message-attachments", r.file_url);
          if (p) attRefs.add(p);
        });

        const storyAll = await listAll(admin, "stories");
        const storyOrphans = storyAll.filter((p) => !storyRefs.has(p));
        deletedFiles += await removeBatch(admin, "stories", storyOrphans);

        const attAll = await listAll(admin, "message-attachments");
        const attOrphans = attAll.filter((p) => !attRefs.has(p));
        deletedFiles += await removeBatch(admin, "message-attachments", attOrphans);
        break;
      }
      default:
        return json({ error: "Invalid category" }, 400);
    }

    return json({ ok: true, deletedRows, deletedFiles });
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
});

function extractPath(bucket: string, url: string | null): string | null {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length));
}

async function listAll(
  admin: ReturnType<typeof createClient>,
  bucket: string,
): Promise<string[]> {
  const out: string[] = [];
  async function walk(prefix: string) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000 });
    if (error || !data) return;
    for (const entry of data) {
      const full = prefix ? `${prefix}/${entry.name}` : entry.name;
      if ((entry as any).id === null || entry.metadata == null) {
        await walk(full);
      } else {
        out.push(full);
      }
    }
  }
  await walk("");
  return out;
}

async function removeBatch(
  admin: ReturnType<typeof createClient>,
  bucket: string,
  paths: string[],
): Promise<number> {
  let n = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const slice = paths.slice(i, i + 100);
    const { data, error } = await admin.storage.from(bucket).remove(slice);
    if (!error && data) n += data.length;
  }
  return n;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}