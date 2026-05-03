ALTER TABLE public.post_comments ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.post_comments(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_post_comments_post_parent ON public.post_comments(post_id, parent_id, created_at);

CREATE OR REPLACE FUNCTION public.notify_post_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  owner_id uuid;
  parent_author uuid;
BEGIN
  SELECT user_id INTO owner_id FROM public.posts WHERE id = NEW.post_id;
  IF owner_id IS NOT NULL AND owner_id <> NEW.user_id THEN
    INSERT INTO public.notifications(user_id, actor_id, type, post_id, comment_id, preview)
    VALUES (owner_id, NEW.user_id, 'post_comment', NEW.post_id, NEW.id, left(NEW.content, 140));
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    SELECT user_id INTO parent_author FROM public.post_comments WHERE id = NEW.parent_id;
    IF parent_author IS NOT NULL
       AND parent_author <> NEW.user_id
       AND parent_author IS DISTINCT FROM owner_id THEN
      INSERT INTO public.notifications(user_id, actor_id, type, post_id, comment_id, preview)
      VALUES (parent_author, NEW.user_id, 'post_comment', NEW.post_id, NEW.id, left(NEW.content, 140));
    END IF;
  END IF;

  RETURN NEW;
END $function$;