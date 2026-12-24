-- Values from .env. Safe to run again after changing .env (see docs/RUNBOOK.md).
\set pn `echo "$PHONE_NUMBER_ID"`
\set sales `echo "$SALES_WHATSAPP"`
\set manager `echo "$MANAGER_WHATSAPP"`
\set demo `echo "$DEMO"`
INSERT INTO settings (key, value, note) VALUES
 ('phone_number_id', :'pn', 'Meta: Phone Number ID'),
 ('sales_whatsapp', coalesce(normalize_phone(:'sales'), ''), 'Gets new and late leads'),
 ('manager_whatsapp', coalesce(normalize_phone(:'manager'), ''), 'Gets leads nobody called')
ON CONFLICT (key) DO UPDATE SET value = excluded.value;
-- DEMO=1: always open, and minutes instead of hours, so the whole story can be watched in one sitting.
UPDATE settings s SET value = v.value FROM (VALUES
 ('work_days', '0,1,2,3,4,5,6', '0,1,2,3,4'), ('work_start', '00:00', '09:00'), ('work_end', '24:00', '18:00'),
 ('call_within_hot', '3', '15'), ('call_within_warm', '6', '60'), ('call_within_cold', '15', '480')) v(key, value, normal)
 WHERE s.key = v.key AND :'demo' = '1';
