const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isValidEmail = (v) => typeof v === 'string' && v.length <= 254 && EMAIL_RE.test(v.trim());

// Names: 2-100 characters, letters from any language (Sinhala, Tamil, English...),
// spaces, dots, hyphens and apostrophes. Digits and symbols are rejected.
export function validateFullName(raw) {
  if (typeof raw !== 'string') return { error: 'Full name is required.' };
  const value = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (value.length < 2) return { error: 'Full name must be at least 2 characters.' };
  if (value.length > 100) return { error: 'Full name must be 100 characters or fewer.' };
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(value)) {
    return { error: 'Full name can only contain letters, spaces, dots, hyphens and apostrophes.' };
  }
  return { value };
}
