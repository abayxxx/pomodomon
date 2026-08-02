// Coercion helpers for anything read out of storage.
//
// Storage belongs to the user: it can be edited by hand, left over from an
// older version of the extension, or half-written if something failed mid-save.
// None of that is an attack — a local-only extension can't defend against its
// own user, and there's nothing here worth stealing. It's about not rendering
// `NaN` at someone because a field came back as a string.
//
// Every helper returns a usable value rather than throwing. A screen that
// silently falls back to sane defaults beats one that breaks.

export function toNumber(value, { min = -Infinity, max = Infinity, fallback = 0 } = {}) {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(Math.max(number, min), max);
}

/** A whole, non-negative count. */
export function toCount(value, { max = Number.MAX_SAFE_INTEGER, fallback = 0 } = {}) {
  return Math.floor(toNumber(value, { min: 0, max, fallback }));
}

export function toBool(value, fallback = false) {
  return typeof value === 'boolean' ? value : fallback;
}

/** A trimmed string, or the fallback when it's empty or not a string at all. */
export function toText(value, { maxLength = 200, fallback = null } = {}) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed || fallback;
}

/** A timestamp that could plausibly be one, or null. */
export function toTimestamp(value, fallback = null) {
  const number = toNumber(value, { min: 0, fallback: NaN });
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

export function toArray(value) {
  return Array.isArray(value) ? value : [];
}

/** One of a known set, or the first as a default. */
export function toEnum(value, allowed, fallback = allowed[0]) {
  return allowed.includes(value) ? value : fallback;
}
