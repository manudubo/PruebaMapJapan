/**
 * A person's name as the page shows it. The identity provider can send a name assembled from first and last name
 * with a separator ("Manu -") when one part is empty; showing that leaves a dangling dash. Only the parts that exist
 * are kept: whitespace is collapsed and separators at either end are dropped. Empty in, empty out (the caller words
 * the fallback).
 */
const EDGE = /^[\s\-‐-―−,;:|/.]+|[\s\-‐-―−,;:|/]+$/gu;

export function cleanPersonName(name: string | null | undefined): string {
  if (!name) return '';
  return name.replace(/\s+/g, ' ').replace(EDGE, '').trim();
}
