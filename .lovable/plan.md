## Problem

Changing a relationship throws **"stack depth limit exceeded"**.

The `sync_relationship_trigger` on `public.contacts` (AFTER INSERT OR UPDATE) calls `sync_relationship()`, which upserts the mirror contact row with `DO UPDATE SET relationship = NEW.relationship`. That UPDATE fires the same trigger on the mirror row, which upserts back into the original row, which fires again… infinite loop until Postgres's stack depth limit is hit.

The previous implementation likely relied on Postgres detecting the no-op, but `DO UPDATE` always fires `AFTER UPDATE` triggers — even when values are unchanged.

## Fix

Update `public.sync_relationship()` so it short-circuits when the mirror row already has the same relationship. One migration, no app code changes.

```sql
CREATE OR REPLACE FUNCTION public.sync_relationship()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
$$;
```

This breaks the cycle: when the mirror's UPDATE fires the trigger, the original row already matches, so the function returns immediately.

## Files

- New migration redefining `public.sync_relationship()`.
- No frontend changes.

## Verification

After the migration, changing a relationship in the chat header should succeed and both sides of the contact pair should show the new value.
