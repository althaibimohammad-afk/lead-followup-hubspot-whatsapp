const $ = s => document.querySelector(s), STEP = { welcome: 'Welcome on WhatsApp', classify: 'Message read and graded', hubspot: 'Saved in HubSpot', alert: 'Agent alerted', late_sales: 'Late alert to agent', late_manager: 'Late alert to manager' };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
let zone; const clock = s => new Date(s).toLocaleString('en-GB', { timeZone: zone, weekday: 'short', hour: '2-digit', minute: '2-digit' });
const span = min => min < 1 ? '1 min' : min < 60 ? Math.round(min) + ' min' : min < 2880 ? Math.round(min / 60) + ' h' : Math.round(min / 1440) + ' days';
function draw(d) {
  zone = d.timezone; const w = d.week, now = new Date(d.now), n = $('#nums'); n.replaceChildren();
  for (const [v, t, bad] of [[w.leads, 'leads'], [w.hot, 'hot'], [w.waiting, 'waiting for a call'], [w.late, 'past the deadline', w.late > 0], [w.median_minutes == null ? '–' : span(w.median_minutes), 'usual time to first call']]) { const x = el('div', bad ? 'bad' : ''); x.append(el('b', '', v), el('span', '', t)); n.append(x); }
  const list = $('#list'); list.replaceChildren(); if (!d.leads.length) list.append(el('li', 'empty', 'No leads yet. Send one from the form.'));
  for (const l of d.leads) {
    const li = el('li'), g = el('div', 'g ' + (l.grade || ''), l.grade || 'New'); if (l.score != null) g.append(el('small', '', l.score + ' points'));
    const who = el('div', 'who'); who.append(el('b', '', l.name), document.createTextNode(' ' + l.ref)); who.append(el('p', '', l.topic[0].toUpperCase() + l.topic.slice(1) + (l.area ? ', ' + l.area : '') + '. ' + (l.summary || '')));
    const due = el('div', 'due'); if (l.status === 'contacted') due.append(el('span', 'ok', 'Called after ' + span((new Date(l.contacted_at) - new Date(l.created_at)) / 6e4))); else if (l.status === 'closed') due.append(el('span', '', 'Closed')); else if (!l.due_at && l.grade) due.append(el('span', '', 'No call needed')); else if (l.due_at) { const m = (new Date(l.due_at) - now) / 6e4; due.append(el('span', m < 0 ? 'late' : '', m < 0 ? 'Late by ' + span(-m) : 'Call by ' + clock(l.due_at))); }
    due.append(el('p', 'sub', 'Received ' + clock(l.created_at)));
    const steps = el('ul', 'steps'); for (const t of l.tasks || []) { const s = el('li', t.state); s.append(el('i', 'dot'), el('span', '', STEP[t.step] + ({ waiting: t.error ? ': trying again soon' : ': waiting', running: ': working', failed: ': failed', done: t.error === 'not needed' ? ': not needed' : '' })[t.state]));
      if (t.state === 'failed') { const b = el('button', 'plain', 'Try again'); b.onclick = () => { b.disabled = true; load({ action: 'retry', task: t.id }); }; s.append(b, el('span', 'why', t.error)); } steps.append(s); }
    li.append(g, who, due, steps); list.append(li);
  }
  const e = $('#errs'); e.hidden = !d.errors.length; e.querySelector('ul').replaceChildren(...d.errors.map(x => el('li', '', `${clock(x.last)}, ${x.node}: ${x.message}${x.times > 1 ? ` (${x.times} times)` : ''}`)));
  $('#fresh').textContent = 'Updated ' + clock(d.now);
}
async function load(body = {}) { try { const r = await fetch('api/board', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw 0; draw(await r.json()); } catch { $('#fresh').textContent = 'No answer from n8n. Trying again.'; } }
load(); setInterval(() => document.hidden || load(), 10000);
