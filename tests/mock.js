// Local stand-ins for HubSpot, Meta and Gemini. Used only by the test run; no real service is contacted.
const https = require('https'), fs = require('fs');
exports.state = { wa: [], ai: [], calls: [], contacts: new Map(), deals: [], waFail: {}, hubDown: false, dealLost: 0, aiMode: 'ok', script: {} };
const S = exports.state; let n = 0;
const STATUS = ['NEW', 'OPEN', 'IN_PROGRESS', 'OPEN_DEAL', 'UNQUALIFIED', 'ATTEMPTED_TO_CONTACT', 'CONNECTED', 'BAD_TIMING'];
const PROPS = { contacts: ['email', 'firstname', 'lastname', 'phone', 'hs_lead_status', 'hs_legal_basis'], deals: ['dealname', 'pipeline', 'dealstage', 'amount', 'description'] };
const bad = (kind, p) => Object.keys(p).find(k => !PROPS[kind].includes(k)) || (p.hs_lead_status && !STATUS.includes(p.hs_lead_status) && 'hs_lead_status');
function hubspot(req, path, b, send) {
  S.calls.push(path);
  if (req.headers.authorization !== 'Bearer test-key') return send(401, { status: 'error', message: 'Authentication credentials not found.', category: 'INVALID_AUTHENTICATION' });
  if (S.hubDown) return send(503, { status: 'error', message: 'Service temporarily unavailable' });
  if (path === '/crm/objects/2026-09/contacts/batch/upsert') return send(200, { status: 'COMPLETE', results: b.inputs.map(i => {
    if (i.idProperty !== 'email' || !i.id || bad('contacts', i.properties)) throw Error('contact body');
    if (i.properties.hs_legal_basis !== ';Legitimate interest – prospect/lead') throw Error('missing: [hs_legal_basis]');
    const old = S.contacts.get(i.id), c = old || { id: String(5000 + S.contacts.size), properties: {} }; Object.assign(c.properties, i.properties); S.contacts.set(i.id, c); return { ...c, new: !old }; }) });
  if (path === '/crm/objects/2026-09/deals/search') { const f = b.filterGroups[0].filters[0], r = S.deals.filter(d => f.operator === 'EQ' && d.properties[f.propertyName] === f.value); return send(200, { total: r.length, results: r }); }
  if (path === '/crm/objects/2026-09/deals') {
    if (bad('deals', b.properties) || !b.properties.dealname || !b.properties.dealstage || !b.associations?.[0]?.to?.id || b.associations[0].types[0].associationTypeId !== 3) return send(400, { status: 'error', message: 'Property values were not valid' });
    const d = { id: String(9000 + S.deals.length), properties: b.properties, contact: String(b.associations[0].to.id) }; S.deals.push(d);
    if (S.dealLost > 0) { S.dealLost--; return send(502, { message: 'Bad gateway' }); }       // created, but the answer got lost
    return send(201, d);
  }
  if (path === '/crm/objects/2026-09/contacts/batch/read') {
    if (!b.inputs?.length || b.inputs.length > 100) return send(400, { message: 'inputs' });
    const all = [...S.contacts.values()], r = b.inputs.map(i => all.find(c => c.id === i.id)).filter(Boolean); return send(r.length < b.inputs.length ? 207 : 200, { status: 'COMPLETE', results: r });
  }
  send(404, { message: 'mock: ' + path });
}
exports.start = dir => new Promise(done => https.createServer({ key: fs.readFileSync(dir + '/s.key'), cert: fs.readFileSync(dir + '/s.crt') }, (req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
    const raw = Buffer.concat(chunks).toString(), host = req.headers.host, url = new URL(req.url, 'https://' + host);
    const send = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    let body = {}; try { body = JSON.parse(raw) } catch { }
    if (host.startsWith('api.hubapi')) { try { return hubspot(req, url.pathname, body, send); } catch (e) { return send(400, { message: String(e) }); } }
    if (host.startsWith('graph.') && url.pathname.endsWith('/messages')) {
      if (S.waFail[body.to] > 0) { S.waFail[body.to]--; return send(400, { error: { message: '(#132001) Template name does not exist in the translation', code: 132001 } }); }
      const p = body.template?.components?.[0]?.parameters ?? [];
      if (body.type !== 'template' || p.length !== 4 || p.some(x => !x.text || /[\n\t]| {4}/.test(x.text))) return send(400, { error: { message: '(#132000) parameters', code: 132000 } });
      S.wa.push({ to: body.to, name: body.template.name, lang: body.template.language.code, p: p.map(x => x.text), id: url.pathname }); return send(200, { messages: [{ id: 'wamid.' + ++n }] });
    }
    if (host.startsWith('generativelanguage')) {
      S.ai.push(raw); if (S.aiMode === 'down') return send(503, { error: { code: 503, message: 'overloaded', status: 'UNAVAILABLE' } });
      const key = Object.keys(S.script).find(k => raw.includes(k));
      const out = { summary: 'Wants a property.', timeline: 'unknown', wants_visit: false, area: '', spam: false, ...(S.script[key] || {}) };
      const o = { candidates: [{ content: { role: 'model', parts: [{ text: S.aiMode === 'garbage' ? 'This lead is hot, call now!' : '```json\n' + JSON.stringify(out) + '\n```' }] }, finishReason: 'STOP', index: 0 }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } };
      if (url.pathname.includes('stream')) { res.writeHead(200, { 'content-type': 'text/event-stream' }); return res.end('data: ' + JSON.stringify(o) + '\r\n\r\n'); }
      return send(200, o);
    }
    send(404, { error: { message: 'mock: ' + req.method + ' ' + host + req.url } });
  });
}).listen(443, '127.0.0.1', done));
