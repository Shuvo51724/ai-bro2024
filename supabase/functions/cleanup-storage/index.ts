import { createClient } from "npm:@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const result: Record<string, number> = {
    expiredStories: 0,
    storyOrphans: 0,
    attachmentOrphans: 0,
    pageVisits: 0,
    userSessions: 0,
    notifications: 0,
    cleanupRuns: 0,
    orphanStoryViews: 0,
  };

  // Optional body: { trigger: 'manual' | 'scheduled' }
  let trigger: "manual" | "scheduled" = "manual";
  try {
    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      if (body?.trigger === "scheduled") trigger = "scheduled";
    }
  } catch { /* ignore */ }

  // Create a run row so we can log this attempt
  const { data: runRow } = await admin
    .from("cleanup_runs")
    .insert({ trigger, status: "running" })
    .select("id")
    .single();
  const runId = runRow?.id as string | undefined;

  try {
    // 1. Delete expired story rows + their files
    const { data: expired } = await admin
      .from("stories")
      .select("id, media_url")
      .lt("expires_at", new Date().toISOString());
    if (expired && expired.length) {
      const paths = expired
        .map((s) => extractPath("stories", s.media_url))
        .filter((p): p is string => !!p);
      if (paths.length) {
        await admin.storage.from("stories").remove(paths);
      }
      await admin
        .from("stories")
        .delete()
        .in("id", expired.map((s) => s.id));
      result.expiredStories = expired.length;
    }

    // 2. Walk stories bucket; remove files not referenced by any row
    const storyUrls = new Set<string>();
    {
      const { data } = await admin.from("stories").select("media_url");
      data?.forEach((r: any) => storyUrls.add(r.media_url));
    }
    result.storyOrphans = await pruneBucket(admin, "stories", storyUrls);

    // 3. Walk message-attachments bucket
    const attUrls = new Set<string>();
    {
      const { data } = await admin
        .from("messages")
        .select("file_url")
        .not("file_url", "is", null);
      data?.forEach((r: any) => r.file_url && attUrls.add(r.file_url));
    }
    result.attachmentOrphans = await pruneBucket(admin, "message-attachments", attUrls);

    // 4. Row-level cleanup (page_visits, user_sessions, notifications, cleanup_runs, orphan story_views)
    try {
      const { data: rowResult, error: rowErr } = await admin.rpc("cleanup_old_rows");
      if (!rowErr && rowResult) {
        result.pageVisits = (rowResult as any).page_visits ?? 0;
        result.userSessions = (rowResult as any).user_sessions ?? 0;
        result.notifications = (rowResult as any).notifications ?? 0;
        result.cleanupRuns = (rowResult as any).cleanup_runs ?? 0;
        result.orphanStoryViews = (rowResult as any).orphan_story_views ?? 0;
      }
    } catch { /* non-fatal */ }

    if (runId) {
      await admin.from("cleanup_runs").update({
        status: "success",
        finished_at: new Date().toISOString(),
        expired_stories_deleted: result.expiredStories,
        story_orphans_deleted: result.storyOrphans,
        attachment_orphans_deleted: result.attachmentOrphans,
        page_visits_deleted: result.pageVisits,
        user_sessions_deleted: result.userSessions,
        notifications_deleted: result.notifications,
        cleanup_runs_deleted: result.cleanupRuns,
        orphan_story_views_deleted: result.orphanStoryViews,
      }).eq("id", runId);
    }
    return json({ ok: true, ...result });
  } catch (err) {
    const message = (err as Error).message;
    if (runId) {
      await admin.from("cleanup_runs").update({
        status: "error",
        finished_at: new Date().toISOString(),
        error: message,
        expired_stories_deleted: result.expiredStories,
        story_orphans_deleted: result.storyOrphans,
        attachment_orphans_deleted: result.attachmentOrphans,
        page_visits_deleted: result.pageVisits,
        user_sessions_deleted: result.userSessions,
        notifications_deleted: result.notifications,
        cleanup_runs_deleted: result.cleanupRuns,
        orphan_story_views_deleted: result.orphanStoryViews,
      }).eq("id", runId);
    }
    return json({ error: message, ...result }, 500);
  }
});

function extractPath(bucket: string, url: string | null): string | null {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length));
}

async function pruneBucket(
  admin: ReturnType<typeof createClient>,
  bucket: string,
  referencedUrls: Set<string>,
): Promise<number> {
  const referencedPaths = new Set<string>();
  referencedUrls.forEach((u) => {
    const p = extractPath(bucket, u);
    if (p) referencedPaths.add(p);
  });

  const allPaths: string[] = [];
  async function walk(prefix: string) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000 });
    if (error || !data) return;
    for (const entry of data) {
      const full = prefix ? `${prefix}/${entry.name}` : entry.name;
      if ((entry as any).id === null || entry.metadata == null) {
        await walk(full);
      } else {
        allPaths.push(full);
      }
    }
  }
  await walk("");

  const orphans = allPaths.filter((p) => !referencedPaths.has(p));
  if (orphans.length) {
    // batch removal in 100s
    for (let i = 0; i < orphans.length; i += 100) {
      await admin.storage.from(bucket).remove(orphans.slice(i, i + 100));
    }
  }
  return orphans.length;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}