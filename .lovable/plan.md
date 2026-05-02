## Problem

The existing `sync_relationship` trigger on `contacts` mirrors the relationship by copying the **same** value to the reverse row. So if user A sets B as `brother`, B currently also sees A as `brother` instead of `sister`.

## Fix

Update the `public.sync_relationship()` function to compute the **reverse role** before writing the mirror row, using this mapping:

| I set them as | They get (reverse) |
|---|---|
| friend | friend |
| best_friend | best_friend |
| brother | sister |
| sister | brother |
| boyfriend | girlfriend |
| girlfriend | boyfriend |
| husband | wife |
| wife | husband |

### Migration (single function replace)

```sql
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
    ELSE NEW.relationship  -- friend, best_friend
  END;

  SELECT relationship INTO existing
  FROM public.contacts
  WHERE user_id = NEW.contact_id AND contact_id = NEW.user_id;

  -- Already correctly mirrored — stop recursion.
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
```

### Backfill existing mismatched rows

After replacing the function, re-assert all current contacts so the trigger rewrites the mirrors with the new reverse logic:

```sql
UPDATE public.contacts SET updated_at = now();
```

The trigger fires on UPDATE and will normalize every reverse row in one pass. The recursion guard exits as soon as the mirror matches.

## Out of scope

- No frontend changes. `ChatHeader`, `ConversationList`, and the relationship-themes UI already render whatever role the current user holds for a contact, so once the DB stores the correct reversed role, each side automatically sees the right label/icon/accent.
- No schema changes (enum already includes all 8 roles).
- No RLS changes.

## Files / actions

1. Migration: replace `public.sync_relationship()` as above.
2. Migration (same file): run the `UPDATE public.contacts SET updated_at = now();` backfill.
