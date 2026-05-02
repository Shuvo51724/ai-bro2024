-- Add post_media child table for multi-image carousel posts
CREATE TABLE public.post_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  media_url text NOT NULL,
  media_type text NOT NULL CHECK (media_type IN ('image','video')),
  duration_seconds int,
  position int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_post_media_post_position ON public.post_media(post_id, position);

ALTER TABLE public.post_media ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Post media visible to authenticated"
  ON public.post_media FOR SELECT TO authenticated USING (true);

CREATE POLICY "Owners insert media"
  ON public.post_media FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND p.user_id = auth.uid()));

CREATE POLICY "Owners update media"
  ON public.post_media FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND p.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND p.user_id = auth.uid()));

CREATE POLICY "Owners delete media"
  ON public.post_media FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND p.user_id = auth.uid()));

-- Backfill existing posts as a single-media entry
INSERT INTO public.post_media (post_id, media_url, media_type, duration_seconds, position, created_at)
SELECT id, media_url, media_type, duration_seconds, 0, created_at
FROM public.posts
WHERE media_url IS NOT NULL;

-- Add edited_at marker to posts
ALTER TABLE public.posts ADD COLUMN edited_at timestamptz;

-- Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.post_media;
ALTER TABLE public.post_media REPLICA IDENTITY FULL;