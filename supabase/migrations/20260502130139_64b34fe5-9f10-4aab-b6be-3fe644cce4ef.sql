-- Backfill: ensure every reactor has a story_views row (except story owners)
INSERT INTO public.story_views (story_id, viewer_id, viewed_at)
SELECT sr.story_id, sr.user_id, sr.created_at
FROM public.story_reactions sr
JOIN public.stories s ON s.id = sr.story_id
WHERE s.user_id <> sr.user_id
ON CONFLICT (story_id, viewer_id) DO NOTHING;

-- Safety net trigger: when someone reacts to a story, ensure a view row exists
CREATE OR REPLACE FUNCTION public.ensure_story_view_from_reaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE owner_id uuid;
BEGIN
  SELECT user_id INTO owner_id FROM public.stories WHERE id = NEW.story_id;
  IF owner_id IS NULL OR owner_id = NEW.user_id THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.story_views (story_id, viewer_id, viewed_at)
  VALUES (NEW.story_id, NEW.user_id, COALESCE(NEW.created_at, now()))
  ON CONFLICT (story_id, viewer_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ensure_story_view_from_reaction ON public.story_reactions;
CREATE TRIGGER trg_ensure_story_view_from_reaction
  AFTER INSERT ON public.story_reactions
  FOR EACH ROW EXECUTE FUNCTION public.ensure_story_view_from_reaction();