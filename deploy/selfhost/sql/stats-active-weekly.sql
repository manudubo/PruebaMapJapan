-- STATS-01: active users per ISO week (UTC) for the last :weeks weeks: distinct pseudonymous actors
-- (HMAC hashes, never ids) that produced at least one event. Events with no actor (recovery, rate limits,
-- or no EVENTS_HMAC_SECRET set) cannot be attributed and are reported separately, not guessed.
-- Run by scripts/stats.sh through psql (-v weeks=N); read-only. No actor value is ever selected.
SELECT to_char(w, 'IYYY-"W"IW') AS week,
       count(DISTINCT e.actor)  AS active_users,
       count(e.id)              AS events,
       count(e.id) FILTER (WHERE e.actor IS NULL) AS events_without_actor
  FROM generate_series(
         date_trunc('week', now() AT TIME ZONE 'UTC') - make_interval(weeks => :weeks - 1),
         date_trunc('week', now() AT TIME ZONE 'UTC'),
         interval '1 week') AS w
  LEFT JOIN app_events e
    ON e.created_at >= w AT TIME ZONE 'UTC'
   AND e.created_at <  (w + interval '1 week') AT TIME ZONE 'UTC'
 GROUP BY w
 ORDER BY w;
