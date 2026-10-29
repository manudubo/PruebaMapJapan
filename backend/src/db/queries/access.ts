// ---------------------------------------------------------------------------
// Who may do what on a trip (COLLAB-01). The ONE place that maps a role to the actions it may take.
//
//   owner  : trips.user_id. Has no trip_collaborators row.
//   editor : an accepted collaborator who may change the trip's content.
//   viewer : an accepted collaborator who may only read.
//
// A caller with no role gets `not_found` from the ownership cascade (SEC-22), never a 403. A caller with
// a role that lacks the action gets `forbidden` (HTTP 403): they already know the trip exists.
//
// Adding a role: (1) add it to COLLABORATOR_ROLES, (2) give it a row in GRANTS (the type forces this),
// (3) widen trip_collaborators_role_check in a new migration. Nothing else decides permissions.
// ---------------------------------------------------------------------------

/** Roles the owner can hand out. */
export const COLLABORATOR_ROLES = ['viewer', 'editor'] as const;
export type CollaboratorRole = (typeof COLLABORATOR_ROLES)[number];

export type Role = 'owner' | CollaboratorRole;

/**
 * What a request wants to do to a trip.
 *  - read                 : the trip and everything under it
 *  - edit_content         : destinations, days, activities, hotel
 *  - edit_trip            : the trip's own facts (name, description, dates, cover, countries)
 *  - share                : public/private visibility and the public link
 *  - manage_collaborators : invite, change role, remove
 *  - delete_trip          : delete the whole trip
 *  - owner_data           : the owner's private data on the trip: the budget and booking reference codes
 *  - calendar             : the private calendar subscription link (see, turn on, reset, turn off); holding the link
 *                           shows the whole plan, so it is the owner's alone
 */
export const ACTIONS = ['read', 'edit_content', 'edit_trip', 'share', 'manage_collaborators', 'delete_trip', 'owner_data', 'calendar'] as const;
export type Action = (typeof ACTIONS)[number];

const GRANTS: Record<Role, readonly Action[]> = {
  owner: ACTIONS,
  editor: ['read', 'edit_content'],
  viewer: ['read'],
};

export function can(role: Role, action: Action): boolean {
  return GRANTS[role].includes(action);
}

/** Every action a role may take (sent to the client so it can hide controls; the server still enforces). */
export function permissionsOf(role: Role): Action[] {
  return [...GRANTS[role]];
}

export type NotFound = { error: 'not_found' };
export type Forbidden = { error: 'forbidden'; role: Role };
