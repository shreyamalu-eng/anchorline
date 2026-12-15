-- Minimum score set from the 5-day replay (docs/calibration.md). A new version, so earlier runs keep theirs.
-- On an empty database this does nothing: version 1 is then created with the calibrated defaults.
insert into conditions (version, params_json, changed_by, summary)
select 2, params_json || '{"min_score": 0.1, "min_score_floor": 0.08}'::jsonb, 'system', 'Minimum score set to 0.10 (floor 0.08) from a replay of 8-14 December'
from conditions where version = 1;
