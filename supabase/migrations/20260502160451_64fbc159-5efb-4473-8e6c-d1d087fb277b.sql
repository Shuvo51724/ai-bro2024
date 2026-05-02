
CREATE OR REPLACE FUNCTION public.sync_relationship()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  reverse_rel public.relationship_type;
  existing public.relationship_type;
BEGIN
  reverse_rel := CASE NEW.relationship
    WHEN 'brother'    THEN 'sister'::public.relationship_type
    WHEN 'sister'     THEN 'brother'::public.relationship_type
    WHEN 'boyfriend'  THEN 'girlfriend'::public.relationship_type
    WHEN 'girlfriend' THEN 'boyfriend'::public.relationship_type
    WHEN 'husband'    THEN 'wife'::public.relationship_type
    WHEN 'wife'       THEN 'husband'::public.relationship_type
    ELSE NEW.relationship
  END;

  SELECT relationship INTO existing
  FROM public.contacts
  WHERE user_id = NEW.contact_id AND contact_id = NEW.user_id;

  IF existing IS NOT DISTINCT FROM reverse_rel THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.contacts (user_id, contact_id, relationship)
  VALUES (NEW.contact_id, NEW.user_id, reverse_rel)
  ON CONFLICT (user_id, contact_id)
  DO UPDATE SET relationship = reverse_rel, updated_at = now();

  RETURN NEW;
END;
$$;

UPDATE public.contacts SET updated_at = now();
