/**
 * The collaboration writes both fake backends share (COLLAB-01 / COLLAB-02): invite, change role, remove, resend, leave,
 * answer an invitation. They answer like backend/src/routes/trips.ts (status and envelope) and keep no state: the lists
 * the dashboard and the editor read stay whatever the spec passed to `mockApi` (`sharedTrips`, `invitations`).
 *
 * `null` means "not a collaboration route": the caller goes on to its own routing and, if nothing matches, to the
 * `mock_unmodelled` guard. A verb the real route does not have is NOT answered here, so it reaches that guard too.
 */

export interface CollabAnswer {
  status: number;
  body: unknown;
}

/** What every invitation attempt answers, whoever the address belongs to (backend INVITATION_ACCEPTED_MESSAGE). */
export const INVITATION_ACCEPTED_MESSAGE = 'If that person has an account, they will see the invitation.';

const ok = (data?: unknown, message?: string): CollabAnswer => ({
  status: 200,
  body: { success: true, ...(data === undefined ? {} : { data }), ...(message === undefined ? {} : { message }) },
});

/** `path` is the API path without the `/api` prefix, e.g. `/trips/5/collaborators/2/resend`. */
export function collabRoute(method: string, path: string, body: Record<string, unknown> = {}): CollabAnswer | null {
  const m = (re: RegExp) => re.exec(path);

  // ---- the owner's side: /trips/:tripId/collaborators ---------------------------------------------------------
  if (m(/^\/trips\/\d+\/collaborators$/) && method === 'POST') {
    const email = body['email'];
    const role = body['role'];
    if (typeof email !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) || (role !== 'viewer' && role !== 'editor')) {
      return { status: 422, body: { success: false, error: 'Validation failed', code: 'validation_failed' } };
    }
    return { status: 202, body: { success: true, message: INVITATION_ACCEPTED_MESSAGE } };
  }
  if (m(/^\/trips\/\d+\/collaborators\/(\d+)$/)) {
    if (method === 'PATCH') {
      const role = body['role'];
      if (role !== 'viewer' && role !== 'editor') return { status: 422, body: { success: false, error: 'Validation failed', code: 'validation_failed' } };
      return ok({ id: Number(m(/(\d+)$/)![1]), role, status: 'accepted' });
    }
    if (method === 'DELETE') return ok(undefined, 'Collaborator removed');
  }
  if (m(/^\/trips\/\d+\/collaborators\/\d+\/resend$/) && method === 'POST') {
    return ok({ expires_at: '2026-12-01T00:00:00.000Z' });
  }
  if (m(/^\/trips\/\d+\/membership$/) && method === 'DELETE') return ok(undefined, 'You left the trip');

  // ---- the invitee's side: /trips/invitations/:id/(accept|decline) ----------------------------------------------
  const answer = m(/^\/trips\/invitations\/(\d+)\/(accept|decline)$/);
  if (answer && method === 'POST') {
    return answer[2] === 'accept' ? ok({ trip_id: 1, role: 'viewer' }) : ok(undefined, 'Invitation declined');
  }
  return null;
}
