const $ = s => document.querySelector(s), f = $('#f');
const AR = { demo: 'مشروع تجريبي. شركة Olive Gate Realty وهمية.', h1: 'احكيلنا شو بتحتاج، ووكيلنا بيتصل فيك.', lead: 'شراء أو إيجار أو بيع في عمّان: نموذج قصير بيوصل للشخص المناسب.', n1: 'بيوصلك رقم الطلب فورًا.', n2: 'إذا وافقت، بيوصلك تأكيد على واتساب.', n3: 'الوكيل بيقرأ رسالتك قبل ما يتصل، فما بتعيد الكلام.',
  name: 'الاسم الكامل', phone: 'رقم الهاتف', email: 'البريد الإلكتروني', intent: 'بدي', buy: 'أشتري', rent: 'أستأجر', sell: 'أبيع', property: 'نوع العقار', apartment: 'شقة', villa: 'فيلا', land: 'أرض', office: 'مكتب', area: 'المنطقة (اختياري)', budget: 'الميزانية بالدينار (اختياري)',
  timeline: 'متى؟', t0: 'مش متأكد', t1: 'هذا الشهر', t2: 'خلال 3 أشهر', t3: 'لاحقًا', message: 'شو لازم يعرف الوكيل؟ (اختياري)', wa: 'ابعثولي التأكيد على واتساب.', send: 'أرسل الطلب', ok1: 'وصلنا طلبك', ok2: 'وكيلنا رح يتصل فيك. خلي هذا الرقم معك.', more: 'إرسال طلب ثاني', foot: 'بياناتك بتُستخدم للرد على هذا الطلب فقط.',
  'e-name': 'اكتب اسمك الكامل', 'e-phone': 'الرقم مش صحيح. مثال: 0790000000', 'e-email': 'البريد مش صحيح', 'e-intent': 'اختر واحدًا', 'e-property': 'اختر واحدًا', 'e-budget': 'اكتب رقمًا فقط', net: 'ما قدرنا نرسل الطلب. جرّب مرة ثانية.', busy: 'جاري الإرسال' };
const EN = { 'e-name': 'Enter your full name', 'e-phone': 'This number does not look right. Example: 0790000000', 'e-email': 'This email does not look right', 'e-intent': 'Choose one', 'e-property': 'Choose one', 'e-budget': 'Enter a number only', net: 'The request was not sent. Please try again.', busy: 'Sending' };
document.querySelectorAll('[data-t]').forEach(e => EN[e.dataset.t] = e.textContent);
let lang = 'en'; const t = k => (lang === 'ar' ? AR : EN)[k];
function show(l) {
  lang = l; document.documentElement.lang = l; document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-t]').forEach(e => e.textContent = t(e.dataset.t)); $('#lang').textContent = l === 'ar' ? 'English' : 'العربية'; $('#lang').lang = l === 'ar' ? 'en' : 'ar'; errors([]);
}
function errors(list) { f.querySelectorAll('.err').forEach(e => e.textContent = ''); f.querySelectorAll('[aria-invalid]').forEach(e => e.removeAttribute('aria-invalid'));
  list.forEach(k => { const e = $('#e-' + k), i = $('#' + k); if (e && i) { e.textContent = t('e-' + k); i.setAttribute('aria-invalid', 'true'); i.setAttribute('aria-describedby', 'e-' + k); } }); if (list.length) $('#' + list[0])?.focus(); }
$('#lang').onclick = () => show(lang === 'ar' ? 'en' : 'ar'); if (location.hash === '#ar') show('ar');
f.onsubmit = async ev => {
  ev.preventDefault(); errors([]); const b = $('#send'); b.disabled = true; b.textContent = t('busy');
  try {
    const r = await fetch('api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...Object.fromEntries(new FormData(f)), lang, source: 'website' }) }), d = await r.json();
    if (r.status === 422 && d.errors) errors(d.errors); else if (!d.ok) throw 0; else { $('#ref').textContent = d.ref; f.hidden = true; $('#done').hidden = false; $('#done').focus(); }
  } catch { $('#e-form').textContent = t('net'); }
  b.disabled = false; b.textContent = t('send');
};
f.oninput = e => { const m = $('#e-' + e.target.id); if (m) { m.textContent = ''; e.target.removeAttribute('aria-invalid'); } };
$('#more').onclick = () => { f.reset(); f.hidden = false; $('#done').hidden = true; $('#name').focus(); };
