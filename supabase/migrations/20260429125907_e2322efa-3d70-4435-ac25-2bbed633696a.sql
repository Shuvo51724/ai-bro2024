CREATE OR REPLACE FUNCTION public.sync_relationship()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  existing public.relationship_type;
BEGIN
  SELECT relationship INTO existing
  FROM public.contacts
  WHERE user_id = NEW.contact_id AND contact_id = NEW.user_id;

  -- Mirror row already in sync — stop the recursion here.
  IF existing IS NOT DISTINCT FROM NEW.relationship THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.contacts (user_id, contact_id, relationship)
  VALUES (NEW.contact_id, NEW.user_id, NEW.relationship)
  ON CONFLICT (user_id, contact_id)
  DO UPDATE SET relationship = NEW.relationship, updated_at = now();

  RETURN NEW;
END;
$function$;