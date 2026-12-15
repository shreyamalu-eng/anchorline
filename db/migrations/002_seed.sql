insert into settings (key, value) values ('kill_switch', 'false'), ('families_illustrative', 'true');

-- No family dataset was supplied: equal shares, labelled "illustrative allocation" in the dashboard.
insert into families (id, name, share_pct)
select n, 'Family ' || lpad(n::text, 2, '0'), 100.0 / 14 from generate_series(1, 14) n;
