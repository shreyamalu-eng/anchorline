-- The daytime inbox check is a job of its own.
alter table runs drop constraint runs_job_check;
alter table runs add constraint runs_job_check check (job in ('premarket','intraday','preclose','postclose','inbox'));
