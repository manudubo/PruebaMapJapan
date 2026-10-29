-- STATS-01: browser errors per UTC day for the last :days days (zero days included), from client_errors
-- (CLIENTERR-01). Run by scripts/stats.sh through psql (-v days=N); read-only; counts only.
SELECT d::date AS day,
       count(c.id) FILTER (WHERE c.kind = 'error')                AS errors,
       count(c.id) FILTER (WHERE c.kind = 'unhandledrejection')   AS unhandled_rejections,
       count(DISTINCT c.path)                                     AS pages
  FROM generate_series(((now() AT TIME ZONE 'UTC')::date - (:days - 1))::timestamp, (now() AT TIME ZONE 'UTC')::date::timestamp, interval '1 day') AS d
  LEFT JOIN client_errors c
    ON c.created_at >= d AT TIME ZONE 'UTC'
   AND c.created_at <  (d + interval '1 day') AT TIME ZONE 'UTC'
 GROUP BY d
 ORDER BY d;
