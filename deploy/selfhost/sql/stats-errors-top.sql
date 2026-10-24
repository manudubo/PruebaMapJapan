-- STATS-01: the ten most frequent browser errors of the last :days days, by page and (clipped, already
-- scrubbed) message. Free text from the browser, so it is only shown to the owner on the server, never stored
-- anywhere else. Run by scripts/stats.sh through psql (-v days=N); read-only.
SELECT count(*) AS times,
       kind,
       path,
       left(message, 100) AS message
  FROM client_errors
 WHERE created_at >= now() - make_interval(days => :days)
 GROUP BY kind, path, left(message, 100)
 ORDER BY count(*) DESC, max(created_at) DESC
 LIMIT 10;
