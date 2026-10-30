/**
 * Collaboration (COLLAB-01): what the signed-in person may do on a trip, and the words for it.
 *
 * The server decides and enforces (404 for no access, 403 `insufficient_role`); everything here only
 * decides what to SHOW. A trip without a `role` (an older backend, a trip that was just created, the
 * public page) is treated as owned, which is what it was before collaboration existed.
 */

export type TripRole = 'owner' | 'editor' | 'viewer';
export type CollaboratorRole = 'editor' | 'viewer';

export type Permission =
  | 'read'
  | 'edit_content'
  | 'edit_trip'
  | 'share'
  | 'manage_collaborators'
  | 'delete_trip'
  | 'owner_data'
  | 'calendar';

/** Same table as backend/src/db/queries/access.ts; used only when the server did not send `permissions`. */
const FALLBACK: Record<TripRole, readonly Permission[]> = {
  owner: ['read', 'edit_content', 'edit_trip', 'share', 'manage_collaborators', 'delete_trip', 'owner_data', 'calendar'],
  editor: ['read', 'edit_content'],
  viewer: ['read'],
};

export interface AccessSource {
  role?: TripRole | undefined;
  permissions?: Permission[] | undefined;
  owner_name?: string | undefined;
}

export interface Access {
  role: TripRole;
  can(permission: Permission): boolean;
  /** Not allowed to change the plan itself (destinations, days, places, hotel). */
  readOnly: boolean;
  isOwner: boolean;
}

export function accessOf(trip: AccessSource | null | undefined): Access {
  const role: TripRole = trip?.role ?? 'owner';
  const granted = new Set<Permission>(trip?.permissions ?? FALLBACK[role]);
  return {
    role,
    can: (p) => granted.has(p),
    readOnly: !granted.has('edit_content'),
    isOwner: role === 'owner',
  };
}

export const ROLE_LABEL: Record<TripRole, string> = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' };

/** One line the owner reads next to a role choice. */
export const ROLE_HELP: Record<CollaboratorRole, string> = {
  viewer: 'Can see the whole trip. Cannot change anything.',
  editor: 'Can change destinations, days, places and hotels. Cannot share, delete the trip or manage people.',
};

/** Why the plan is read only, in words (never colour alone). Null when the person can edit. */
export function readOnlyReason(trip: AccessSource | null | undefined): string | null {
  const access = accessOf(trip);
  if (!access.readOnly) return null;
  const owner = trip?.owner_name ? ` by ${trip.owner_name}` : '';
  return `View only. You have the Viewer role on this trip, which is owned${owner}. Ask the owner for the Editor role if you need to make changes.`;
}

/** Why the trip's own details (name, dates, countries) are locked for an editor. */
export const OWNER_ONLY_DETAILS = 'Only the owner can change the name, dates and countries of a trip. You can edit its destinations, days, places and hotels.';
export const OWNER_ONLY_SHARING = 'Only the owner can share this trip publicly, stop sharing it or manage who collaborates.';
