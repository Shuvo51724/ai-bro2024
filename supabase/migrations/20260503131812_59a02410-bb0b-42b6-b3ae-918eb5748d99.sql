-- Comment reactions
CREATE TABLE IF NOT EXISTS public.post_comment_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id uuid NOT NULL REFERENCES public.post_comments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  emoji text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (comment_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_pcr_comment ON public.post_comment_reactions(comment_id);

ALTER TABLE public.post_comment_reactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Comment reactions visible to authenticated"
  ON public.post_comment_reactions FOR SELECT TO authenticated USING (true);

CREATE POLICY "Users add own comment reactions"
  ON public.post_comment_reactions FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own comment reactions"
  ON public.post_comment_reactions FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users delete own comment reactions"
  ON public.post_comment_reactions FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Notification trigger
CREATE OR REPLACE FUNCTION public.notify_comment_reaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  comment_author uuid;
  related_post uuid;
BEGIN
  SELECT user_id, post_id INTO comment_author, related_post
  FROM public.post_comments WHERE id = NEW.comment_id;
  IF comment_author IS NULL OR comment_author = NEW.user_id THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.notifications(user_id, actor_id, type, post_id, comment_id, emoji)
  VALUES (comment_author, NEW.user_id, 'comment_reaction', related_post, NEW.comment_id, NEW.emoji);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_notify_comment_reaction ON public.post_comment_reactions;
CREATE TRIGGER trg_notify_comment_reaction
AFTER INSERT ON public.post_comment_reactions
FOR EACH ROW EXECUTE FUNCTION public.notify_comment_reaction();

-- Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.post_comment_reactions;

-- Chat message edited timestamp
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS edited_at timestamptz;