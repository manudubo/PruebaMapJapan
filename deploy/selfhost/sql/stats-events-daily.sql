-- STATS-01: product events per UTC day and type, for the last :days days (zero days included).
-- Run by scripts/stats.sh through psql (-v days=N); read-only. Counts only: no actor is selected.
SELECT d::date AS day,
       count(e.id) FILTER (WHERE e.event_type = 'signup_verified') AS signup_verified,
       count(e.id) FILTER (WHERE e.event_type = 'trip_created')    AS trip_created,
       count(e.id) FILTER (WHERE e.event_type = 'trip_shared')     AS trip_shared,
       count(e.id) FILTER (WHERE e.event_type = 'trip_deleted')    AS trip_deleted,
       count(e.id) FILTER (WHERE e.event_type = 'otp_failed')      AS otp_failed,
       count(e.id) FILTER (WHERE e.event_type = 'ratelimit')       AS ratelimit
  FROM generate_series(((now() AT TIME ZONE 'UTC')::date - (:days - 1))::timestamp, (now() AT TIME ZONE 'UTC')::date::timestamp, interval '1 day') AS d
  LEFT JOIN app_events e
    ON e.created_at >= d AT TIME ZONE 'UTC'
   AND e.created_at <  (d + interval '1 day') AT TIME ZONE 'UTC'
 GROUP BY d
 ORDER BY d;
