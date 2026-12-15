-- Kept so a report that failed to send can be resent exactly as written.
alter table emails add column html text;
