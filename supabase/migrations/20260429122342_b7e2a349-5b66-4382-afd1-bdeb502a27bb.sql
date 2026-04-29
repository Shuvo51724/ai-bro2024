
-- Missing FK that breaks the reactions join (root cause of slow chat)
ALTER TABLE public.message_reactions
  ADD CONSTRAINT message_reactions_message_id_fkey
  FOREIGN KEY (message_id) REFERENCES public.messages(id) ON DELETE CASCADE;

-- Helpful indexes
CREATE INDEX IF NOT EXISTS idx_messages_conv_created
  ON public.messages (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_message_seen_by_message_id
  ON public.message_seen_by (message_id);

CREATE INDEX IF NOT EXISTS idx_message_deletions_message_id
  ON public.message_deletions (message_id);

-- Scheduled cleanup tables
CREATE TABLE public.cleanup_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled BOOLEAN NOT NULL DEFAULT false,
  frequency TEXT NOT NULL DEFAULT 'daily' CHECK (frequency IN ('daily','weekly')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID
);
INSERT INTO public.cleanup_settings (id) VALUES (1);

ALTER TABLE public.cleanup_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view cleanup settings"
  ON public.cleanup_settings FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can update cleanup settings"
  ON public.cleanup_settings FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE public.cleanup_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  trigger TEXT NOT NULL CHECK (trigger IN ('manual','scheduled')),
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','success','error')),
  expired_stories_deleted INT NOT NULL DEFAULT 0,
  story_orphans_deleted INT NOT NULL DEFAULT 0,
  attachment_orphans_deleted INT NOT NULL DEFAULT 0,
  error TEXT
);
CREATE INDEX idx_cleanup_runs_started_at ON public.cleanup_runs (started_at DESC);

ALTER TABLE public.cleanup_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view cleanup runs"
  ON public.cleanup_runs FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

NOTIFY pgrst, 'reload schema';
