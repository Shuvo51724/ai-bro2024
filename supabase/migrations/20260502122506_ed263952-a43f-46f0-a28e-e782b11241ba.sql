-- ===== Posts =====
CREATE TABLE public.posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  caption text,
  media_url text NOT NULL,
  media_type text NOT NULL CHECK (media_type IN ('image','video')),
  duration_seconds integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_posts_created_at ON public.posts (created_at DESC);
CREATE INDEX idx_posts_user_id ON public.posts (user_id);

ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Posts visible to authenticated"
  ON public.posts FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users insert own posts"
  ON public.posts FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own posts"
  ON public.posts FOR UPDATE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users delete own posts"
  ON public.posts FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Admins can delete any post"
  ON public.posts FOR DELETE TO authenticated USING (has_role(auth.uid(),'admin'));

CREATE TRIGGER trg_posts_updated_at
  BEFORE UPDATE ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== Post reactions =====
CREATE TABLE public.post_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  emoji text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (post_id, user_id)
);
CREATE INDEX idx_post_reactions_post ON public.post_reactions(post_id);

ALTER TABLE public.post_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Reactions visible to authenticated"
  ON public.post_reactions FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users add own reactions"
  ON public.post_reactions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own reactions"
  ON public.post_reactions FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own reactions"
  ON public.post_reactions FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ===== Post comments =====
CREATE TABLE public.post_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_post_comments_post ON public.post_comments(post_id, created_at);

ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Comments visible to authenticated"
  ON public.post_comments FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users add own comments"
  ON public.post_comments FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own comments"
  ON public.post_comments FOR UPDATE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users delete own comments"
  ON public.post_comments FOR DELETE TO authenticated USING (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND p.user_id = auth.uid())
  );

CREATE TRIGGER trg_post_comments_updated_at
  BEFORE UPDATE ON public.post_comments
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== Story reactions =====
CREATE TABLE public.story_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id uuid NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  emoji text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (story_id, user_id)
);
CREATE INDEX idx_story_reactions_story ON public.story_reactions(story_id);

ALTER TABLE public.story_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Story reactions visible to authenticated"
  ON public.story_reactions FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users add own story reactions"
  ON public.story_reactions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own story reactions"
  ON public.story_reactions FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own story reactions"
  ON public.story_reactions FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ===== In-app notifications =====
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  actor_id uuid,
  type text NOT NULL CHECK (type IN ('post_like','post_comment','story_view','story_reaction','message_mention')),
  post_id uuid,
  comment_id uuid,
  story_id uuid,
  message_id uuid,
  conversation_id uuid,
  emoji text,
  preview text,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_user_read ON public.notifications(user_id, read, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users view own notifications"
  ON public.notifications FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users update own notifications"
  ON public.notifications FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own notifications"
  ON public.notifications FOR DELETE TO authenticated USING (auth.uid() = user_id);
-- Inserts done by triggers (security definer) only — no INSERT policy.

-- ===== Trigger functions =====
CREATE OR REPLACE FUNCTION public.notify_post_reaction()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE owner_id uuid;
BEGIN
  SELECT user_id INTO owner_id FROM public.posts WHERE id = NEW.post_id;
  IF owner_id IS NULL OR owner_id = NEW.user_id THEN RETURN NEW; END IF;
  INSERT INTO public.notifications(user_id, actor_id, type, post_id, emoji)
  VALUES (owner_id, NEW.user_id, 'post_like', NEW.post_id, NEW.emoji);
  RETURN NEW;
END $$;
CREATE TRIGGER trg_notify_post_reaction
  AFTER INSERT ON public.post_reactions
  FOR EACH ROW EXECUTE FUNCTION public.notify_post_reaction();

CREATE OR REPLACE FUNCTION public.notify_post_comment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE owner_id uuid;
BEGIN
  SELECT user_id INTO owner_id FROM public.posts WHERE id = NEW.post_id;
  IF owner_id IS NULL OR owner_id = NEW.user_id THEN RETURN NEW; END IF;
  INSERT INTO public.notifications(user_id, actor_id, type, post_id, comment_id, preview)
  VALUES (owner_id, NEW.user_id, 'post_comment', NEW.post_id, NEW.id, left(NEW.content, 140));
  RETURN NEW;
END $$;
CREATE TRIGGER trg_notify_post_comment
  AFTER INSERT ON public.post_comments
  FOR EACH ROW EXECUTE FUNCTION public.notify_post_comment();

CREATE OR REPLACE FUNCTION public.notify_story_view()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE owner_id uuid;
BEGIN
  SELECT user_id INTO owner_id FROM public.stories WHERE id = NEW.story_id;
  IF owner_id IS NULL OR owner_id = NEW.viewer_id THEN RETURN NEW; END IF;
  -- Dedupe: one story_view notification per (story, viewer)
  IF EXISTS (
    SELECT 1 FROM public.notifications
    WHERE user_id = owner_id AND type = 'story_view'
      AND story_id = NEW.story_id AND actor_id = NEW.viewer_id
  ) THEN RETURN NEW; END IF;
  INSERT INTO public.notifications(user_id, actor_id, type, story_id)
  VALUES (owner_id, NEW.viewer_id, 'story_view', NEW.story_id);
  RETURN NEW;
END $$;
CREATE TRIGGER trg_notify_story_view
  AFTER INSERT ON public.story_views
  FOR EACH ROW EXECUTE FUNCTION public.notify_story_view();

CREATE OR REPLACE FUNCTION public.notify_story_reaction()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE owner_id uuid;
BEGIN
  SELECT user_id INTO owner_id FROM public.stories WHERE id = NEW.story_id;
  IF owner_id IS NULL OR owner_id = NEW.user_id THEN RETURN NEW; END IF;
  INSERT INTO public.notifications(user_id, actor_id, type, story_id, emoji)
  VALUES (owner_id, NEW.user_id, 'story_reaction', NEW.story_id, NEW.emoji);
  RETURN NEW;
END $$;
CREATE TRIGGER trg_notify_story_reaction
  AFTER INSERT ON public.story_reactions
  FOR EACH ROW EXECUTE FUNCTION public.notify_story_reaction();

-- ===== Storage bucket =====
INSERT INTO storage.buckets (id, name, public)
VALUES ('post-media','post-media', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Post media is publicly readable"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'post-media');

CREATE POLICY "Users upload to their own post-media folder"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'post-media' AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "Users delete their own post-media"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'post-media' AND auth.uid()::text = (storage.foldername(name))[1]);

-- ===== Realtime =====
ALTER PUBLICATION supabase_realtime ADD TABLE public.posts;
ALTER PUBLICATION supabase_realtime ADD TABLE public.post_reactions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.post_comments;
ALTER PUBLICATION supabase_realtime ADD TABLE public.story_reactions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;