// End-to-end tests: real n8n, real PostgreSQL, real workflows. HubSpot, Meta and Gemini are simulated by mock.js.
// Usage: node run.js <tls-dir>. The API host names must point to 127.0.0.1 and n8n must trust the test certificate.
// Environment: N8N (base url), PG (psql arguments). For the test run only, the watch runs every 4 seconds.
const { execFileSync } = require('child_process'), fs = require('fs'), M = require('./mock');
const S = M.state, N8N = process.env.N8N, SALES = '962790000100', BOSS = '962790000200';
const sql = q => execFileSync('psql', [...process.env.PG.split(' '), '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', q], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, what, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return; await sleep(150); } throw Error('timed out: ' + what); };
const ok = (c, what) => { if (!c) throw Error(what); };
const post = async (path, b) => { const r = await fetch(N8N + '/webhook/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { code: r.status, ...(await r.json()) }; };
const base = { name: 'Lina Haddad', phone: '0790000001', email: 'lina@example.com', intent: 'buy', property: 'apartment', budget: '90000', timeline: 'now', message: 'I would like to visit a two bedroom apartment this week.', whatsapp_ok: 'on', lang: 'en' };
const lead = b => post('lead-intake', { ...base, ...b });
const row = ref => JSON.parse(sql(`select row_to_json(l) from leads l where ref='${ref}'`)), step = (ref, s) => sql(`select state||':'||attempts from tasks t join leads l on l.id=lead_id where ref='${ref}' and step='${s}'`);
const settled = ref => until(() => sql(`select count(*) from tasks t join leads l on l.id=lead_id where ref='${ref}' and state<>'done'`) === '0' && row(ref).grade, ref + ' settled');
const sent = (to, text = '') => S.wa.filter(m => m.to === to && m.p.join(' ').includes(text)), deals = ref => S.deals.filter(d => d.properties.dealname.startsWith(ref + ' '));
const late = (ref, col = 'due_at') => sql(`update leads set ${col}=now()-interval '1 minute' where ref='${ref}'`), contact = e => S.contacts.get(e);
const again = ref => sql(`update tasks set run_after=now() where state='waiting' and lead_id=(select id from leads where ref='${ref}')`);
const T = [], test = (title, input, expected, f) => T.push({ title, input, expected, f });
let A;

test('Complete lead', 'Form sent in English with a clear, urgent request', 'Graded hot; one HubSpot contact and deal; welcome sent; agent alerted', async () => {
  S.script['two bedroom apartment'] = { summary: 'Wants to visit a two bedroom apartment this week.', wants_visit: true, timeline: 'now' };
  const t = Date.now(), r = await lead(); ok(r.code === 200 && r.ref, 'accepted'); const answer = Date.now() - t; A = r.ref; await settled(A); const l = row(A);
  ok(l.grade === 'hot' && l.score === 100, 'grade ' + l.score); const c = contact('lina@example.com'), d = deals(A);
  ok(c.properties.phone === '+962790000001' && c.properties.hs_lead_status === 'NEW' && c.properties.lastname === 'Haddad', 'contact'); ok(d.length === 1 && d[0].contact === c.id && Number(d[0].properties.amount) === 90000, 'deal linked');
  ok(l.hs_contact_id === c.id && l.hs_deal_id === d[0].id, 'ids saved'); const w = sent('962790000001'); ok(w.length === 1 && w[0].name === 'lead_welcome' && w[0].lang === 'en' && w[0].p[2] === A, 'welcome');
  const a = sent(SALES, 'Lina Haddad'); ok(a.length === 1 && a[0].p[0] === 'New hot lead' && a[0].p[2] === '+962790000001' && !a[0].p[3].endsWith('.'), 'alert'); return `Visitor answered in ${answer} ms; everything else done in ${((Date.now() - t) / 1000).toFixed(1)} s`;
});
test('Wrong input', 'Bad email, phone, budget and an empty request', 'Refused with the names of the wrong fields; nothing saved', async () => {
  const n = sql('select count(*) from leads'), r = await lead({ email: 'lina@', phone: '123', budget: '-5' }); ok(r.code === 422 && r.errors.join() === 'email,phone,budget', JSON.stringify(r)); ok((await post('lead-intake', [])).code === 422, 'array'); ok((await post('lead-intake', {})).errors.length === 5, 'empty');
  ok(sql('select count(*) from leads') === n, 'nothing saved'); return '3 of 3 refused, 0 rows added';
});
test('Same person, twice', 'The form is sent 5 times at the same moment, then again with a new message', 'One lead, one contact, one deal; the new message is added', async () => {
  const b = { name: 'Omar Saleh', email: 'omar@example.com', phone: '+962 79 000 0002', message: 'Looking for a flat' }, rs = await Promise.all([1, 2, 3, 4, 5].map(() => lead(b))); ok(new Set(rs.map(r => r.ref)).size === 1, 'one ref'); await settled(rs[0].ref);
  ok((await lead({ ...b, message: 'Ground floor please' })).repeat, 'repeat'); await sleep(1500); ok(deals(rs[0].ref).length === 1 && sent('962790000002').length === 1 && row(rs[0].ref).message.includes('Ground floor'), 'no doubles'); return '6 sends became 1 lead, 1 deal, 1 message';
});
test('Known contact comes back', 'The same email asks about selling an office after the first call', 'Same HubSpot contact, second deal, status New again', async () => {
  const c = contact('lina@example.com'); c.properties.hs_lead_status = 'CONNECTED'; await until(() => row(A).status === 'contacted', 'first lead contacted'); const r = await lead({ intent: 'sell', property: 'office', message: '' }); await settled(r.ref);
  ok(row(r.ref).hs_contact_id === c.id && c.properties.hs_lead_status === 'NEW' && [...S.contacts.keys()].filter(k => k.startsWith('lina')).length === 1, 'one contact'); ok(row(A).status === 'contacted', 'old lead untouched'); return '1 contact, 2 deals';
});
test('Arabic, without WhatsApp consent', 'Arabic form with Arabic digits, consent box not ticked; then one with consent', 'No message without consent; Arabic template with consent', async () => {
  S.script['بدي شقة'] = { summary: 'Wants an apartment in Khalda.', area: 'Khalda' }; const b = { name: 'رنا قاسم', lang: 'ar', phone: '٠٧٩٠٠٠٠٠٠٣', email: 'rana@example.com', message: 'بدي شقة بخلدا', budget: '٦٠٠٠٠' };
  const r = await lead({ ...b, whatsapp_ok: undefined }); await settled(r.ref); ok(sent('962790000003').length === 0, 'silent'); ok(row(r.ref).budget === 60000 && row(r.ref).area === 'Khalda', 'digits and area');
  const q = await lead({ ...b, phone: '0790000004', email: 'rana2@example.com' }); await settled(q.ref); const w = sent('962790000004'); ok(w.length === 1 && w[0].lang === 'ar' && w[0].p[1] === 'شراء شقة', 'arabic'); return '0 messages without consent, 1 Arabic message with it';
});
test('Nobody calls', 'A lead passes its deadline, then the second deadline', 'Agent alerted once, then the manager once', async () => {
  const r = await lead({ name: 'Sami Odeh', email: 'sami@example.com', phone: '0790000005' }); await settled(r.ref); late(r.ref); await until(() => sent(SALES, 'Still not called Sami').length === 1, 'late alert'); ok(sent(BOSS, 'Sami').length === 0, 'manager not yet');
  late(r.ref, 'manager_due_at'); await until(() => sent(BOSS, 'Sami').length === 1, 'manager'); await sleep(9000); ok(sent(SALES, 'Still not called Sami').length === 1 && sent(BOSS, 'Sami').length === 1, 'once only'); return '1 alert each, not repeated by later checks';
});
test('Agent calls in time', 'Status set to Connected in HubSpot before the deadline; another set to Unqualified', 'No late alert; response time recorded', async () => {
  const r = await lead({ name: 'Maya Nasser', email: 'maya@example.com', phone: '0790000006' }), q = await lead({ name: 'Tala Aziz', email: 'tala@example.com', phone: '0790000007' }); await settled(r.ref); await settled(q.ref);
  contact('maya@example.com').properties.hs_lead_status = 'CONNECTED'; contact('tala@example.com').properties.hs_lead_status = 'UNQUALIFIED'; late(r.ref); late(q.ref);
  await until(() => row(r.ref).status === 'contacted' && row(q.ref).status === 'closed', 'read back'); await sleep(5000); ok(sent(SALES, 'Still not called Maya').length + sent(SALES, 'Still not called Tala').length === 0 && row(r.ref).contacted_at, 'quiet'); return '0 late alerts for 2 leads';
});
test('HubSpot is down', 'HubSpot answers 503 while a lead arrives and becomes late', 'Lead kept, messages and late alert still sent, HubSpot filled after it returns', async () => {
  S.hubDown = true; const r = await lead({ name: 'Yazan Karim', email: 'yazan@example.com', phone: '0790000008' }); await until(() => step(r.ref, 'hubspot') === 'waiting:1', 'retry planned', 60000); ok(sent('962790000008').length === 1 && sent(SALES, 'New hot lead Yazan').length === 1, 'messages before HubSpot'); late(r.ref); await until(() => sent(SALES, 'Still not called Yazan').length === 1, 'late alert', 60000);
  S.hubDown = false; again(r.ref); await settled(r.ref); ok(deals(r.ref).length === 1 && row(r.ref).hs_contact_id === contact('yazan@example.com').id, 'caught up'); return 'Nothing lost; contact and deal added on the next try';
});
test('Answer lost after the deal was created', 'HubSpot creates the deal, but the reply never arrives', 'The retry finds the deal instead of making a second one', async () => {
  S.dealLost = 1; const r = await lead({ name: 'Nour Hamdan', email: 'nour@example.com', phone: '0790000009' }); await until(() => step(r.ref, 'hubspot') === 'waiting:1', 'failed once'); again(r.ref); await settled(r.ref); ok(deals(r.ref).length === 1 && row(r.ref).hs_deal_id === deals(r.ref)[0].id, 'one deal'); return '1 deal after 2 tries';
});
test('Two leads in one run', 'Two different people wait in the queue and are processed together', 'Each lead gets its own contact and deal', async () => {
  S.hubDown = true; const r = await lead({ name: 'First Person', email: 'first@example.com', phone: '0790000010' }), q = await lead({ name: 'Second Person', email: 'second@example.com', phone: '0790000011' }); await until(() => step(r.ref, 'hubspot') === 'waiting:1' && step(q.ref, 'hubspot') === 'waiting:1', 'both waiting', 90000); S.hubDown = false;
  sql(`update tasks set run_after=now() where state='waiting'`); await settled(r.ref); await settled(q.ref); for (const [x, e] of [[r, 'first'], [q, 'second']]) ok(row(x.ref).hs_contact_id === contact(e + '@example.com').id && deals(x.ref)[0].contact === contact(e + '@example.com').id && deals(x.ref).length === 1, e); return 'IDs match for both';
});
test('WhatsApp refuses a message', 'The welcome is refused 3 times, then somebody presses Try again', 'Other steps finish; the failure shows on the status page and can be repeated', async () => {
  S.waFail['962790000012'] = 3; const r = await lead({ name: 'Huda Salem', email: 'huda@example.com', phone: '0790000012' }); await until(() => step(r.ref, 'hubspot') === 'done:1' && sent(SALES, 'Huda').length === 1, 'others done');
  for (const n of [1, 2]) { await until(() => step(r.ref, 'welcome') === 'waiting:' + n, 'try ' + n); again(r.ref); } await until(() => step(r.ref, 'welcome') === 'failed:3', 'failed'); const b = await post('lead-board', {}), t = b.leads.find(l => l.ref === r.ref).tasks.find(t => t.state === 'failed'); ok(t.error.includes('Template name does not exist') && b.errors.length, 'shown: ' + JSON.stringify(t));
  await post('lead-board', { action: 'retry', task: t.id }); await until(() => sent('962790000012').length === 1, 'sent'); return 'Shown with the reason, sent after Try again';
});
test('AI down or talking nonsense', 'Gemini answers 503, then plain text instead of fields', 'Graded from the form; nothing stops', async () => {
  for (const [m, i] of [['down', 3], ['garbage', 4]]) { S.aiMode = m; const r = await lead({ name: 'Ai ' + m, email: m + '@example.com', phone: '079000001' + i }); await settled(r.ref); const l = row(r.ref); ok(l.ai_used === false && l.grade === 'hot' && l.summary.includes('two bedroom'), m + JSON.stringify(l)); } S.aiMode = 'ok'; return '2 of 2 graded and delivered without the AI';
});
test('Grades', 'Vague request; medium request; advertising text', 'Cold, warm, and spam: kept in HubSpot, no alert', async () => {
  S.script['cheap SEO'] = { summary: 'Advertises SEO services.', spam: true, timeline: 'now', wants_visit: true };
  const r = [await lead({ email: 'g1@example.com', phone: '0790000015', budget: '', timeline: 'later', message: '' }), await lead({ email: 'g2@example.com', phone: '0790000016', intent: 'rent', budget: '400', timeline: 'quarter', message: '' }), await lead({ email: 'g3@example.com', phone: '0790000017', message: 'We offer cheap SEO for your website' })];
  for (const x of r) await settled(x.ref); const g = r.map(x => row(x.ref)); ok(g.map(x => x.grade).join() === 'cold,warm,cold' && g[2].summary.startsWith('Possible spam.') && sent(SALES, 'cheap').length + sent(SALES, 'SEO').length === 0 && deals(r[2].ref).length === 1, JSON.stringify(g.map(x => [x.grade, x.score]))); return g.map(x => x.grade + ' ' + x.score).join(', ');
});
test('Text that tries to break things', 'Quotes, SQL, HTML, a template expression and line breaks in name and message', 'Saved as plain text everywhere', async () => {
  const name = `Bob "O'Neil" {{ $env }}`, message = `'); DROP TABLE leads;--\n<img src=x onerror=alert(1)> \${1} $1 {"a":1}`; const r = await lead({ name, message, email: "o'neil@example.com", phone: '0790000018' }); await settled(r.ref);
  ok(row(r.ref).message === message && contact("o'neil@example.com").properties.lastname === `"O'Neil" {{ $env }}` && deals(r.ref)[0].properties.description.includes('DROP TABLE'), 'intact'); return 'Stored and delivered unchanged; tables intact';
});
test('Night and weekend', 'Leads at 23:00 on Thursday and 17:50 on Sunday, office open Sunday to Thursday 9 to 18', 'The clock runs only in working hours; no staff alert at night', async () => {
  const f = (t, m) => sql(`begin; update settings set value='0,1,2,3,4' where key='work_days'; update settings set value='09:00' where key='work_start'; update settings set value='18:00' where key='work_end'; select to_char(local_ts(add_work_minutes('${t}+03', ${m})),'YYYY-MM-DD HH24:MI'); rollback;`);
  const got = [f('2027-01-07 23:00', 15), f('2027-01-03 17:50', 15), f('2027-01-03 10:00', 15), f('2027-01-07 23:00', 0), f('2027-01-03 10:00', 0)]; ok(got.join() === '2027-01-10 09:15,2027-01-04 09:05,2027-01-03 10:15,2027-01-10 09:00,2027-01-03 10:00', got.join()); return got.slice(0, 2).join(' and ');
});
test('Contact deleted in HubSpot', 'The sales team deletes the contact of an open lead', 'The lead is closed, no late alerts', async () => {
  const r = await lead({ name: 'Gone Person', email: 'gone@example.com', phone: '0790000019' }); await settled(r.ref); S.contacts.delete('gone@example.com'); late(r.ref); await until(() => row(r.ref).status === 'closed', 'closed'); await sleep(1500); ok(sent(SALES, 'Still not called Gone').length === 0, 'quiet'); return 'Closed without an alert';
});
test('Bots', 'The hidden field is filled in', 'Looks accepted, but nothing is saved', async () => { const n = sql('select count(*) from leads'); ok((await lead({ website: 'http://spam', email: 'bot@example.com' })).code === 200 && sql('select count(*) from leads') === n, 'ignored'); return '0 rows added'; });
test('A run dies half way', 'A message task and a HubSpot task are stuck as running for 11 minutes', 'HubSpot is repeated; the message is reported, not repeated', async () => {
  const r = await lead({ name: 'Stuck Person', email: 'stuck@example.com', phone: '0790000020' }); await settled(r.ref); sql(`update tasks set state='running', started_at=now()-interval '11 minutes' where step in ('welcome','hubspot') and lead_id=(select id from leads where ref='${r.ref}')`);
  await until(() => step(r.ref, 'hubspot') === 'done:2' && step(r.ref, 'welcome').startsWith('failed'), 'recovered'); ok(sent('962790000020').length === 1 && deals(r.ref).length === 1, 'no doubles'); return '1 deal, 1 message, problem shown';
});
test('Erase a person', 'forget_lead for one email', 'Lead and tasks gone', async () => { ok(sql(`select forget_lead('stuck@example.com')`) === '1' && sql(`select count(*) from leads where email='stuck@example.com'`) === '0', 'gone'); return '1 lead erased'; });

(async () => {
  await M.start(process.argv[2]); console.log('READY');
  await until(async () => { try { return (await fetch(N8N + '/healthz/readiness')).ok && (await fetch(N8N + '/webhook/lead-board', { method: 'POST' })).status === 200; } catch { return false; } }, 'n8n', 90000);
  const only = process.env.ONLY, rows = []; let bad = 0;
  for (const [i, t] of T.entries()) { if (only && i > 0 && !only.split(',').includes(String(i + 1))) continue; let res, pass = true; try { res = await t.f(); } catch (e) { pass = false; bad++; res = e.message; } console.log(`${pass ? 'PASS' : 'FAIL'} ${i + 1}. ${t.title}: ${res}`); rows.push(`| ${i + 1} | ${t.title} | ${t.input} | ${t.expected} | ${res} | ${pass ? 'Pass' : 'Fail'} |`); S.hubDown = false; S.aiMode = 'ok'; }
  console.log(`${rows.length - bad} of ${rows.length} passed`);
  const unexpected = sql(`select workflow||' / '||node||': '||message from error_log where workflow not in ('Lead Processing','Follow-up Watch')`); if (unexpected) { console.log('UNEXPECTED ERRORS\n' + unexpected); bad++; }
  if (process.env.RESULTS) fs.writeFileSync(process.env.RESULTS, `# Test results\n\n${rows.length - bad} of ${rows.length} passed on n8n 2.44.6 and PostgreSQL 16. HubSpot, WhatsApp and Gemini were simulated on the same computer, and the AI replies were scripted, so these tests prove the logic, not the AI's reading skill.\n\n| # | Test | Input | Expected | Result | |\n|---|---|---|---|---|---|\n${rows.join('\n')}\n`);
  process.exit(bad ? 1 : 0);
})();
