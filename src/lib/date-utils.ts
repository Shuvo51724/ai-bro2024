import { format, formatDistanceToNow } from 'date-fns';

/**
 * Safely format a date value. Returns the fallback string if the value
 * is null, undefined, or cannot be parsed into a valid Date.
 */
export function safeFormat(
  value: string | number | Date | null | undefined,
  fmt: string,
  fallback = ''
): string {
  if (value === null || value === undefined || value === '') return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return fallback;
  try {
    return format(d, fmt);
  } catch {
    return fallback;
  }
}

/** Safely call formatDistanceToNow; returns fallback on invalid input. */
export function safeDistanceToNow(
  value: string | number | Date | null | undefined,
  options?: { addSuffix?: boolean },
  fallback = ''
): string {
  if (value === null || value === undefined || value === '') return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return fallback;
  try {
    return formatDistanceToNow(d, options);
  } catch {
    return fallback;
  }
}