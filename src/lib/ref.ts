/** A landing source code (?ref= / utm_source[:utm_campaign]): lower-case letters, digits and _ : . - only, 1 to 60. */
export const REF_PATTERN = /^[a-z0-9_:.-]{1,60}$/;

/** The code when it is well formed, else null. Used where it is set (proxy), where it is stored (sign-up) and read. */
export function refCode(value: string | null | undefined): string | null {
  // Six digits in a row read like a phone or id number, not a campaign code
  return value && REF_PATTERN.test(value) && !/\d{6}/.test(value) ? value : null;
}

/** For reports: a stored source as it may be shown. Anything not a well-formed code reads "(other)". */
export function shownRef(value: string): string;
export function shownRef(value: string | null): string | null;
export function shownRef(value: string | null): string | null {
  if (value === null || value === "(direct)") return value;
  return refCode(value) ?? "(other)";
}
