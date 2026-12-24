-- Demo company. Change these values to fit a real business.
INSERT INTO settings (key, value, note) VALUES
 ('timezone', 'Asia/Amman', NULL), ('currency', 'JOD', NULL),
 ('work_days', '0,1,2,3,4', '0 = Sunday'), ('work_start', '09:00', NULL), ('work_end', '18:00', NULL),
 ('hours_text_en', 'Sunday to Thursday, 9 AM to 6 PM', 'Used in the WhatsApp message'), ('hours_text_ar', 'من الأحد إلى الخميس، 9 صباحًا حتى 6 مساءً', 'Used in the WhatsApp message'),
 ('call_within_hot', '15', 'Working minutes'), ('call_within_warm', '60', 'Working minutes'), ('call_within_cold', '480', 'Working minutes'),
 ('min_budget_buy', '50000', NULL), ('min_budget_rent', '250', 'Per month'),
 ('hubspot_deal_stage', 'appointmentscheduled', 'Internal ID of the first deal stage'),
 ('template_welcome', 'lead_welcome', 'WhatsApp template, en and ar'), ('template_alert', 'lead_alert', 'WhatsApp template, en');
