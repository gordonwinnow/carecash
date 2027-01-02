/**
 * The name shown on a list row for whoever recorded it. Left out when the household has exactly one active caregiver
 * and she recorded it: then the name says nothing new. Shown in every other case (an employer, a second caregiver,
 * one who has left).
 */
export function rowWho(recordedBy: string, name: string, activeCaretakerIds: string[]): string | null {
  if (activeCaretakerIds.length === 1 && activeCaretakerIds[0] === recordedBy) return null;
  return name || null;
}
