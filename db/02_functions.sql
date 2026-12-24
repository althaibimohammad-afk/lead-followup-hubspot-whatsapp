-- Business rules. n8n carries data between systems; every decision is made here.
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION cfg(k text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT value FROM settings WHERE key = k $$;
CREATE OR REPLACE FUNCTION local_ts(t timestamptz) RETURNS timestamp LANGUAGE sql STABLE AS $$ SELECT t AT TIME ZONE cfg('timezone') $$;
CREATE OR REPLACE FUNCTION latin_digits(t text) RETURNS text LANGUAGE sql IMMUTABLE AS
$$ SELECT translate(t, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789') $$;

-- International digits without +. Jordanian numbers may be typed the local way (079...).
CREATE OR REPLACE FUNCTION normalize_phone(raw text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE p text := regexp_replace(latin_digits(coalesce(raw,'')), '[\s\-().]', '', 'g');
BEGIN
  p := regexp_replace(p, '^(\+|00)', '');
  IF p ~ '^07[789][0-9]{7}$' THEN p := '962' || substr(p, 2); END IF;
  IF p ~ '^9620' THEN p := '962' || substr(p, 5); END IF;
  IF p ~ '^962' THEN RETURN CASE WHEN p ~ '^9627[789][0-9]{7}$' THEN p END; END IF;
  RETURN CASE WHEN p ~ '^[1-9][0-9]{9,14}$' THEN p END;
END $$;

-- WhatsApp template values may not contain line breaks, tabs or long runs of spaces, and may not be empty.
CREATE OR REPLACE FUNCTION one_line(t text, n int) RETURNS text LANGUAGE sql IMMUTABLE AS
$$ SELECT coalesce(nullif(left(btrim(regexp_replace(coalesce(t,''), '\s+', ' ', 'g')), n), ''), '-') $$;

CREATE OR REPLACE FUNCTION log_error(p_workflow text, p_node text, p_message text, p_execution text) RETURNS void LANGUAGE sql AS
$$ INSERT INTO error_log (workflow, node, message, execution) VALUES (p_workflow, p_node, left(p_message, 1000), p_execution) $$;

-- ---------------------------------------------------------------- working hours
-- The clock for calling a lead only runs while the office is open.
CREATE OR REPLACE FUNCTION add_work_minutes(t timestamptz, minutes int) RETURNS timestamptz LANGUAGE plpgsql STABLE AS $$
DECLARE cur timestamp := local_ts(t); left_ interval := make_interval(mins => minutes); d date; o timestamp; c timestamp;
        days int[] := string_to_array(cfg('work_days'), ',')::int[];
BEGIN
  FOR i IN 0..30 LOOP
    d := local_ts(t)::date + i;
    CONTINUE WHEN NOT extract(dow FROM d)::int = ANY (days);
    o := d + cfg('work_start')::time; c := d + cfg('work_end')::time;
    cur := greatest(cur, o);
    CONTINUE WHEN cur >= c;
    IF cur + left_ <= c THEN RETURN (cur + left_) AT TIME ZONE cfg('timezone'); END IF;
    left_ := left_ - (c - cur); cur := c;
  END LOOP;
  RETURN t + interval '30 days';
END $$;

-- ---------------------------------------------------------------- 1. a new lead
CREATE OR REPLACE FUNCTION submit_lead(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE bad text[] := '{}'; l leads; nm text; em text; ph text; bud text; msg text;
BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RETURN '{"ok":false,"errors":["request"]}'; END IF;
  IF coalesce(p->>'website', '') <> '' THEN RETURN '{"ok":true,"ref":"LD-0000"}'; END IF;   -- hidden field: only bots fill it
  nm := one_line(p->>'name', 80); em := lower(btrim(coalesce(p->>'email', ''))); ph := normalize_phone(p->>'phone');
  bud := regexp_replace(latin_digits(coalesce(p->>'budget', '')), '[\s,٬]', '', 'g'); msg := left(btrim(coalesce(p->>'message', '')), 1500);
  IF nm = '-' OR length(nm) < 2 THEN bad := bad || 'name'::text; END IF;
  IF em !~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$' OR length(em) > 200 THEN bad := bad || 'email'::text; END IF;
  IF ph IS NULL THEN bad := bad || 'phone'::text; END IF;
  IF coalesce(p->>'intent', '') NOT IN ('buy','rent','sell') THEN bad := bad || 'intent'::text; END IF;
  IF coalesce(p->>'property', '') NOT IN ('apartment','villa','land','office') THEN bad := bad || 'property'::text; END IF;
  IF bud <> '' AND (bud !~ '^[0-9]{1,9}(\.[0-9]+)?$' OR bud::numeric <= 0) THEN bad := bad || 'budget'::text; END IF;
  IF cardinality(bad) > 0 THEN RETURN jsonb_build_object('ok', false, 'errors', bad); END IF;

  -- The same person sending the form again within a day joins the open lead instead of creating a second one.
  PERFORM pg_advisory_xact_lock(hashtext('lead'));
  SELECT * INTO l FROM leads WHERE status = 'open' AND created_at > now() - interval '24 hours' AND email = em AND phone = ph
    AND intent = p->>'intent' AND property = p->>'property' ORDER BY id DESC LIMIT 1;
  IF FOUND THEN
    IF msg <> '' AND position(msg IN l.message) = 0 THEN UPDATE leads SET message = left(concat_ws(E'\n', nullif(message, ''), msg), 3000) WHERE id = l.id; END IF;
    RETURN jsonb_build_object('ok', true, 'ref', l.ref, 'repeat', true);
  END IF;

  INSERT INTO leads (first_name, last_name, email, phone, lang, intent, property, area, budget, timeline, message, whatsapp_ok, source)
  VALUES (split_part(nm, ' ', 1), btrim(substr(nm, length(split_part(nm, ' ', 1)) + 1)), em, ph,
    CASE WHEN p->>'lang' = 'ar' THEN 'ar' ELSE 'en' END, p->>'intent', p->>'property', left(btrim(coalesce(p->>'area', '')), 80), nullif(bud, '')::numeric,
    CASE WHEN p->>'timeline' IN ('now','quarter','later') THEN p->>'timeline' ELSE 'unknown' END, msg,
    coalesce(p->>'whatsapp_ok', '') IN ('true','on','yes'), one_line(coalesce(p->>'source', 'website'), 40)) RETURNING * INTO l;
  IF l.whatsapp_ok THEN INSERT INTO tasks (lead_id, step) VALUES (l.id, 'welcome'); END IF;
  INSERT INTO tasks (lead_id, step) VALUES (l.id, 'classify');
  RETURN jsonb_build_object('ok', true, 'ref', l.ref, 'whatsapp', l.whatsapp_ok);
END $$;

-- ---------------------------------------------------------------- 2. what must be done next
CREATE OR REPLACE FUNCTION topic(l leads, lng text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE lng WHEN 'ar' THEN
    CASE l.intent WHEN 'buy' THEN 'شراء ' WHEN 'rent' THEN 'استئجار ' ELSE 'بيع ' END || CASE l.property WHEN 'apartment' THEN 'شقة' WHEN 'villa' THEN 'فيلا' WHEN 'land' THEN 'أرض' ELSE 'مكتب' END
  ELSE CASE l.intent WHEN 'buy' THEN 'buying ' WHEN 'rent' THEN 'renting ' ELSE 'selling ' END || CASE l.property WHEN 'apartment' THEN 'an apartment' WHEN 'villa' THEN 'a villa' WHEN 'land' THEN 'land' ELSE 'an office' END END $$;

-- Hands out one task at a time. Two runs can never get the same task.
CREATE OR REPLACE FUNCTION claim_task() RETURNS SETOF jsonb LANGUAGE plpgsql AS $$
DECLARE t tasks; l leads; m jsonb;
BEGIN
  -- A run that died. Safe steps go again; a message may already have been sent, so it is reported instead of repeated.
  UPDATE tasks SET state = 'waiting', run_after = now() WHERE state = 'running' AND started_at < now() - interval '10 minutes' AND step IN ('classify','hubspot');
  UPDATE tasks SET state = 'failed', error = 'The run stopped while sending. Check whether the message arrived.', finished_at = now()
    WHERE state = 'running' AND started_at < now() - interval '10 minutes';

  SELECT * INTO t FROM tasks WHERE state = 'waiting' AND run_after <= now() ORDER BY run_after, id FOR UPDATE SKIP LOCKED LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO l FROM leads WHERE id = t.lead_id;
  IF t.step IN ('late_sales','late_manager') AND l.status <> 'open' THEN     -- someone called in the meantime
    UPDATE tasks SET state = 'done', finished_at = now(), error = 'not needed' WHERE id = t.id;
    RETURN QUERY SELECT claim_task(); RETURN;
  END IF;
  UPDATE tasks SET state = 'running', attempts = attempts + 1, started_at = now() WHERE id = t.id;

  IF t.step = 'welcome' THEN
    m := jsonb_build_object('to', l.phone, 'template', cfg('template_welcome') || '|' || l.lang, 'p1', one_line(l.first_name, 60), 'p2', topic(l, l.lang), 'p3', l.ref, 'p4', cfg('hours_text_' || l.lang));
  ELSIF t.step IN ('alert','late_sales','late_manager') THEN
    m := jsonb_build_object('to', cfg(CASE WHEN t.step = 'late_manager' THEN 'manager_whatsapp' ELSE 'sales_whatsapp' END), 'template', cfg('template_alert') || '|en',
      'p1', CASE t.step WHEN 'alert' THEN 'New ' || l.grade || ' lead' WHEN 'late_sales' THEN 'Still not called' ELSE 'Manager alert, nobody called' END,
      'p2', one_line(concat_ws(' ', l.first_name, l.last_name), 80) || ', ' || topic(l, 'en') || CASE WHEN l.area <> '' THEN ' in ' || one_line(l.area, 60) ELSE '' END,
      'p3', '+' || l.phone,
      'p4', CASE WHEN t.step = 'alert' THEN rtrim(one_line(l.summary, 300), '. ') ELSE l.grade || ' lead, waiting since ' || to_char(local_ts(l.created_at), 'Dy HH24:MI') END);
  END IF;
  RETURN NEXT to_jsonb(l) || jsonb_build_object('task_id', t.id, 'step', t.step, 'kind', CASE WHEN m IS NULL THEN t.step ELSE 'message' END,
    'message_out', m, 'phone_number_id', cfg('phone_number_id'),
    'deal_name', l.ref || ' ' || concat_ws(' ', l.first_name, l.last_name) || ', ' || topic(l, 'en'), 'deal_stage', cfg('hubspot_deal_stage'),
    'deal_text', concat_ws(E'\n', upper(coalesce(l.grade, '')) || ' lead, score ' || l.score || ' of 100', l.summary,
      'Timeline: ' || l.timeline, 'Area: ' || nullif(l.area, ''), 'Budget: ' || l.budget || ' ' || cfg('currency'), 'Language: ' || l.lang, 'Source: ' || l.source, 'Message: ' || nullif(l.message, '')));
END $$;

-- Fixed points, so the same answers always give the same grade. The AI only adds what it read in the message.
CREATE OR REPLACE FUNCTION grade_lead(p_lead int, ai jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE l leads; tl text; s int := 0; g text; sla int; used boolean := jsonb_typeof(ai) = 'object' AND coalesce(ai->>'summary', '') <> '';
BEGIN
  SELECT * INTO l FROM leads WHERE id = p_lead;
  IF NOT used THEN ai := '{}'; END IF;
  tl := CASE WHEN l.timeline = 'unknown' AND ai->>'timeline' IN ('now','quarter','later') THEN ai->>'timeline' ELSE l.timeline END;
  s := CASE tl WHEN 'now' THEN 45 WHEN 'quarter' THEN 25 WHEN 'later' THEN 5 ELSE 10 END
     + CASE WHEN l.intent = 'sell' THEN 25 WHEN l.budget >= cfg('min_budget_' || l.intent)::numeric THEN 25 WHEN l.budget IS NULL THEN 5 ELSE 0 END
     + CASE WHEN ai->>'wants_visit' = 'true' THEN 20 ELSE 0 END
     + CASE WHEN length(l.message) >= 20 THEN 10 ELSE 0 END;
  IF ai->>'spam' = 'true' THEN s := 0; END IF;
  g := CASE WHEN s >= 70 THEN 'hot' WHEN s >= 40 THEN 'warm' ELSE 'cold' END;
  sla := cfg('call_within_' || g)::int;
  UPDATE leads SET score = s, grade = g, timeline = tl, ai_used = used,
    area = CASE WHEN area = '' THEN left(coalesce(ai->>'area', ''), 80) ELSE area END,
    summary = CASE WHEN ai->>'spam' = 'true' THEN 'Possible spam. ' ELSE '' END || one_line(CASE WHEN used THEN ai->>'summary' ELSE coalesce(nullif(l.message, ''), 'No message') END, 300),
    due_at = CASE WHEN s > 0 THEN add_work_minutes(l.created_at, sla) END, manager_due_at = CASE WHEN s > 0 THEN add_work_minutes(l.created_at, sla * 2) END WHERE id = p_lead;
  -- Staff are not woken up at night: outside working hours the alert waits for opening time.
  -- Possible spam is still saved in HubSpot, but nobody is asked to call it.
  IF s > 0 THEN INSERT INTO tasks (lead_id, step, run_after) VALUES (p_lead, 'alert', add_work_minutes(now(), 0)) ON CONFLICT DO NOTHING; END IF;
  -- After the alert, so a slow HubSpot never delays the call.
  INSERT INTO tasks (lead_id, step) VALUES (p_lead, 'hubspot') ON CONFLICT DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION finish_task(p_task int, p_error text, p_data jsonb DEFAULT '{}') RETURNS void LANGUAGE plpgsql AS $$
DECLARE t tasks; r text;
BEGIN
  SELECT * INTO t FROM tasks WHERE id = p_task AND state = 'running' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF t.step = 'classify' THEN            -- without the AI the lead is graded from the form alone
    PERFORM grade_lead(t.lead_id, CASE WHEN p_error IS NULL THEN p_data END);
    IF p_error IS NOT NULL THEN PERFORM log_error('Lead Processing', 'Understand Message', p_error, NULL); END IF;
    p_error := NULL;
  END IF;
  IF t.step = 'hubspot' THEN             -- keep what already worked, so a retry does not repeat it
    UPDATE leads SET hs_contact_id = coalesce(nullif(p_data->>'contact_id', ''), hs_contact_id), hs_deal_id = coalesce(nullif(p_data->>'deal_id', ''), hs_deal_id) WHERE id = t.lead_id;
  END IF;
  IF t.step = 'hubspot' AND p_error IS NULL AND coalesce(p_data->>'deal_id', '') = '' THEN p_error := 'HubSpot answered without a deal ID'; END IF;
  IF p_error IS NULL THEN
    UPDATE tasks SET state = 'done', finished_at = now(), error = NULL WHERE id = p_task; RETURN;
  END IF;
  SELECT ref INTO r FROM leads WHERE id = t.lead_id;
  PERFORM log_error('Lead Processing', t.step, r || ': ' || p_error, NULL);
  IF t.attempts >= (CASE WHEN t.step = 'hubspot' THEN 6 ELSE 3 END) THEN
    UPDATE tasks SET state = 'failed', finished_at = now(), error = left(p_error, 500) WHERE id = p_task;
  ELSE
    UPDATE tasks SET state = 'waiting', error = left(p_error, 500), run_after = now() + make_interval(mins => (ARRAY[1,5,15,60,240])[t.attempts]) WHERE id = p_task;
  END IF;
END $$;

-- ---------------------------------------------------------------- 3. did anybody call?
CREATE OR REPLACE FUNCTION open_leads() RETURNS SETOF jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('inputs', coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', hs_contact_id)) FILTER (WHERE hs_contact_id IS NOT NULL), '[]'))
  FROM (SELECT hs_contact_id FROM leads WHERE status = 'open' AND grade IS NOT NULL ORDER BY due_at LIMIT 100) x
$$;

-- p = HubSpot's answer, or null when HubSpot could not be read. Late alerts go out either way.
CREATE OR REPLACE FUNCTION save_statuses(p jsonb, p_asked jsonb, p_error text) RETURNS TABLE (due_tasks int) LANGUAGE plpgsql AS $$
BEGIN
  IF p_error IS NOT NULL THEN PERFORM log_error('Follow-up Watch', 'Read Lead Status', p_error, NULL); END IF;
  IF jsonb_typeof(p->'results') = 'array' THEN
    UPDATE leads l SET status = CASE WHEN c->'properties'->>'hs_lead_status' = 'UNQUALIFIED' THEN 'closed' ELSE 'contacted' END, contacted_at = now()
      FROM jsonb_array_elements(p->'results') c
      WHERE l.status = 'open' AND l.hs_contact_id = c->>'id' AND coalesce(c->'properties'->>'hs_lead_status', 'NEW') NOT IN ('NEW', '');
    -- Asked for but not returned: the contact was deleted in HubSpot.
    UPDATE leads l SET status = 'closed' WHERE l.status = 'open' AND l.hs_contact_id IN (SELECT i->>'id' FROM jsonb_array_elements(p_asked) i)
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p->'results') c WHERE c->>'id' = l.hs_contact_id);
  END IF;
  INSERT INTO tasks (lead_id, step) SELECT id, 'late_sales' FROM leads WHERE status = 'open' AND due_at <= now() ON CONFLICT DO NOTHING;
  INSERT INTO tasks (lead_id, step) SELECT id, 'late_manager' FROM leads WHERE status = 'open' AND manager_due_at <= now() ON CONFLICT DO NOTHING;
  RETURN QUERY SELECT count(*)::int FROM tasks WHERE (state = 'waiting' AND run_after <= now()) OR (state = 'running' AND started_at < now() - interval '10 minutes');
END $$;

-- ---------------------------------------------------------------- 4. the status page
CREATE OR REPLACE FUNCTION board(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
  IF p->>'action' = 'retry' THEN
    UPDATE tasks SET state = 'waiting', attempts = 0, run_after = now(), error = NULL WHERE state = 'failed' AND id = (p->>'task')::int;
  END IF;
  RETURN (SELECT jsonb_build_object(
    'now', now(), 'timezone', cfg('timezone'),
    'week', (SELECT jsonb_build_object('leads', count(*), 'hot', count(*) FILTER (WHERE grade = 'hot'), 'waiting', count(*) FILTER (WHERE status = 'open'),
       'late', count(*) FILTER (WHERE status = 'open' AND due_at < now()),
       'median_minutes', round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM contacted_at - created_at) / 60))::numeric)) FROM leads WHERE created_at > now() - interval '7 days'),
    'leads', coalesce((SELECT jsonb_agg(x ORDER BY x.open DESC, CASE WHEN x.open THEN x.due_at END, x.created_at DESC) FROM (SELECT l.id, l.ref, concat_ws(' ', l.first_name, l.last_name) AS name, topic(l, 'en') AS topic, l.area, l.grade, l.score, l.summary, l.status, l.status = 'open' AS open,
        l.created_at, l.due_at, l.contacted_at, l.ai_used,
        (SELECT jsonb_agg(jsonb_build_object('id', t.id, 'step', t.step, 'state', t.state, 'error', t.error) ORDER BY t.id) FROM tasks t WHERE t.lead_id = l.id) AS tasks
      FROM leads l WHERE created_at > now() - interval '7 days' ORDER BY (l.status = 'open') DESC, l.created_at DESC LIMIT 50) x), '[]'),
    'errors', coalesce((SELECT jsonb_agg(e ORDER BY e.last DESC) FROM (SELECT workflow, node, message, count(*) AS times, max(at) AS last FROM error_log WHERE at > now() - interval '24 hours' GROUP BY 1, 2, 3 ORDER BY max(at) DESC LIMIT 8) e), '[]')));
END $$;

-- Erase one person on request (delete the contact in HubSpot as well).
CREATE OR REPLACE FUNCTION forget_lead(p_email text) RETURNS int LANGUAGE sql AS $$
  WITH refs AS (SELECT ref FROM leads WHERE email = lower(p_email)), e AS (DELETE FROM error_log USING refs WHERE message LIKE refs.ref || ':%'), d AS (DELETE FROM leads WHERE email = lower(p_email) RETURNING 1)
  SELECT count(*)::int FROM d $$;
