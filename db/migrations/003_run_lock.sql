-- A practice run must never hold the lock that a live run needs.
drop index runs_lock;
create unique index runs_lock on runs (job, slot, trade_date, dry_run) where not forced and status in ('running','success');
