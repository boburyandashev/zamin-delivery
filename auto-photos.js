/**
 * auto-photos.js v2 — brendga yo'naltirilgan avtomatik rasm biriktirish
 *
 * v1 muammosi: stock bo'yicha tartiblash mahalliy/nomsiz tovarlarni ko'tarardi.
 * v2 yechimi:  faqat tanilgan brend nomi bor mahsulotlar tanlanadi.
 *
 * Ishlatish:
 *   node auto-photos.js --dry-run --limit 40      # sinov
 *   node auto-photos.js --limit 400               # jonli
 *   node auto-photos.js --all --limit 100         # brend filtrsiz (past samara)
 *   node auto-photos.js --stats                   # qaysi brendlar bor — sanab beradi
 */

require('dotenv').config();
const pool = require('./db');

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = k => argv.includes(k);

const DRY       = has('--dry-run');
const STATS     = has('--stats');
const NO_FILTER = has('--all');
const LIMIT     = parseInt(arg('--limit', '50'));
const CATEGORY  = arg('--category', null);
const MIN_SCORE = parseFloat(arg('--min-score', '0.42'));
const DELAY_MS  = parseInt(arg('--delay', '1300'));

const TOKEN   = process.env.ADMIN_BOT_TOKEN;
const CHAT_ID = (process.env.ADMIN_CHAT_ID || '').split(',')[0].trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ================= BRENDLAR =================
   Open Food/Beauty/Products Facts'da real qamrovi bor brendlar */
const BRANDS = [
  // Ichimliklar
  'coca-cola','coca cola','pepsi','fanta','sprite','schweppes','7up','mirinda','mountain dew',
  'lipton','nestea','fuse tea','borjomi','nataxtari','bonaqua','bon aqua','hydrolife','asu',
  'red bull','adrenaline','gorilla','monster','burn','rockstar','flash','jaguar','sting',
  'baltika','tuborg','carlsberg','kronenbourg','heineken','corona','budweiser','zatecky',
  'dobriy','rich','j7','sadochok','sandora','viko','bliss','gardi','moya semya','santal',
  // Kofe / choy
  'jacobs','nescafe','carte noire','jardin','tchibo','davidoff','egoiste','lavazza','paulig',
  'ahmad','greenfield','tess','curtis','richard','maitre','hyleys','brooke bond','princess',
  // Sut
  'danone','activia','actimel','prostokvashino','president','hochland','valio','parmalat',
  'savushkin','svalya','bonfesto','ehrmann','campina','alpenland','kefir','milka',
  // Shirinliklar
  'nestle','kitkat','kit kat','snickers','mars','twix','bounty','milky way','m&m',
  'alpen gold','ritter','schogetten','toblerone','ferrero','raffaello','nutella','kinder',
  'roshen','millennium','konti','yashkino','oreo','barni','yubileynoe','lyubyatovo',
  'toffifee','knoppers','haribo','mentos','orbit','trident','dirol','tic tac','halls',
  'chupa chups','skittles','fruittella','fruit-tella','bon pari','ulker','halley','biskolata',
  'alpella','luppo','mcvities','bahlsen','merci','pobeda','rot front','alenka',
  // Sneklar
  'lays','lay s','pringles','cheetos','doritos','estrella','grizzly','flint','xrusteam','tuc',
  // Makaron / yormalar
  'barilla','makfa','makiz','grand di pasta','pasta zara','maltagliati','hercules','gerkules',
  'nordic','myllyn','krupno','uvelka','mistral','agro-alyans',
  // Sous / ziravor
  'heinz','maggi','knorr','galina blanca','bonduelle','mahеev','махеев','calve','sen soy',
  'kikkoman','tabasco','dr oetker','dr.oetker','oetker','omega','kotanyi','santa maria',
  'oleyna','ideal','borges','coopoliva','itlv','santarrita','filippo berio',
  // Tez tayyorlanadigan
  'doshirak','rollton','big bon','bigbon','samyang','buldak','shin ramyon','nongshim','indomie',
  // Gigiyena
  'dove','nivea','camay','palmolive','safeguard','lux','fa ','rexona','old spice','axe',
  'gillette','dorco','bic ','schick','colgate','blend-a-med','oral-b','sensodyne','lacalut',
  'parodontax','listerine','splat','aquafresh','head & shoulders','head&shoulders',
  'pantene','elseve','garnier','loreal','l oreal','schwarzkopf','syoss','gliss','schauma',
  'palette','wella','londa','clear','timotei','shamtu','herbal essences','johnson',
  'nature','vichy','bioderma','eucerin','sebamed','mustela','weleda',
  // Ayollar / bolalar
  'always','kotex','naturella','libresse','bella','discreet','ola','pampers','huggies',
  'libero','merries','goo.n','bebivita','hipp','gerber','agusha','fruto','nutrilon','nutrilak',
  'nestogen','similac','humana','nan ','malyutka','малютка',
  // Ro'zg'or
  'persil','ariel','tide','bimax','losk','myth','миф','perwoll','vernel','lenor','comfort',
  'fairy','aos','pril','sorti','calgon','finish','somat','vanish','bref','cillit','comet',
  'domestos','mr muscle','mr.muscle','sanfor','tualetniy utenok','glade','air wick','airwick',
  'zewa','papia','kleenex','selpak','familia','elma','bulut',
  // Hayvonlar
  'whiskas','felix','friskies','purina','pro plan','royal canin','pedigree','chappi','darling',
  'dreamies','sheba','gourmet','perfect fit','miratorg','catsan',
  // Boshqa
  'nutella','pringles','duracell','energizer','gp batteries','panasonic','philips'
];

const brandRegex = new RegExp(
  '(' + BRANDS.map(b => b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'i'
);

const SOURCE = {
  'Suv va ichimliklar':['food'], 'Sut mahsulotlari':['food'],
  "Go'sht, parranda va baliq":['food'], 'Non va pishiriqlar':['food'],
  'Shirinlik va desertlar':['food'], 'Oziq-ovqat mollari':['food'],
  'Sabzavot va mevalar':['food'], 'Bolalar uchun':['food','beauty'],
  'Gigiyena va parvarish':['beauty','products'], "Ro'zg'or uchun":['products','beauty'],
  'Hayvonlar uchun':['products','food'], 'Kanselyariya':['products'], 'Elektronika':['products'],
};
const HOST = {
  food:'https://world.openfoodfacts.org',
  beauty:'https://world.openbeautyfacts.org',
  products:'https://world.openproductsfacts.org',
};

const NOISE = new Set([
  'gr','g','гр','г','kg','кг','ml','мл','l','л','sht','шт','dona','дона','pcs','pack',
  'упак','пакет','банка','бутилка','пэт','қути','қадоқ','полиэтилен','картон','вакуум',
  'таъми','таъмли','билан','учун','ва','va','uchun','bilan','ta','та','x','х','дл','для',
  'нав','sort','сорт','klassik','классик','оригинал','вкус','вкусом','со','с','и'
]);

/** Brendni topib, uni + keyingi 2 so'zni qidiruv so'roviga aylantiradi */
function buildQuery(raw) {
  const s = String(raw).toLowerCase()
    .replace(/[«»"'`()\[\]{},.;:!?№#*\/\\|+]/g, ' ')
    .replace(/\d+[.,]?\d*\s*(гр|г|kg|кг|ml|мл|l|л|шт|dona|дона|gr|g|%)\b/gi, ' ')
    .replace(/\b\d+[.,]?\d*\b/g, ' ')
    .replace(/\s+/g, ' ').trim();

  const m = s.match(brandRegex);
  if (m) {
    const brand = m[1].trim();
    const rest = s.slice(s.indexOf(brand) + brand.length)
      .split(' ').filter(t => t.length > 2 && !NOISE.has(t)).slice(0, 2).join(' ');
    return (brand + ' ' + rest).trim();
  }
  return s.split(' ').filter(t => t.length > 1 && !NOISE.has(t)).slice(0, 4).join(' ');
}

function tokens(s) {
  return new Set(String(s).toLowerCase()
    .replace(/[^a-zа-яёўқғҳ0-9\s]/gi, ' ').split(/\s+/)
    .filter(t => t.length > 2 && !NOISE.has(t)));
}
function score(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const t of A) {
    if (B.has(t)) { hit++; continue; }
    for (const u of B) {
      if ((t.length >= 4 && u.startsWith(t.slice(0,4))) ||
          (u.length >= 4 && t.startsWith(u.slice(0,4)))) { hit += 0.6; break; }
    }
  }
  return hit / A.size;
}

async function searchSource(host, query) {
  const url = `${host}/cgi/search.pl?search_terms=${encodeURIComponent(query)}` +
              `&search_simple=1&action=process&json=1&page_size=6` +
              `&fields=product_name,product_name_ru,brands,image_front_url,image_url`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'ZaminDelivery/1.0 (uz)' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return (await res.json()).products || [];
}

async function findImage(name, category) {
  const q = buildQuery(name);
  if (!q || q.length < 3) return { ok:false, why:'nom qisqa' };

  let best = null;
  for (const src of (SOURCE[category] || ['products','food'])) {
    let items;
    try { items = await searchSource(HOST[src], q); } catch { continue; }
    for (const p of items) {
      const img = p.image_front_url || p.image_url;
      if (!img) continue;
      const cand = [p.product_name, p.product_name_ru, p.brands].filter(Boolean).join(' ');
      if (!cand) continue;
      const sc = Math.max(score(q, cand), score(cand, q));
      if (!best || sc > best.score) best = { score:sc, img, title:cand.slice(0,58), q };
    }
    if (best && best.score >= 0.75) break;
    await sleep(300);
  }
  if (!best) return { ok:false, why:`topilmadi (so'rov: "${q}")` };
  if (best.score < MIN_SCORE) return { ok:false, why:`zaif ${best.score.toFixed(2)} — ${best.title}` };
  return { ok:true, ...best };
}

async function urlToFileId(imgUrl) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/sendPhoto`, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ chat_id:CHAT_ID, photo:imgUrl, disable_notification:true }),
    signal: AbortSignal.timeout(30000),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(j.description || 'sendPhoto xato');
  const fileId = j.result.photo[j.result.photo.length - 1].file_id;
  fetch(`https://api.telegram.org/bot${TOKEN}/deleteMessage`, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ chat_id:CHAT_ID, message_id:j.result.message_id }),
  }).catch(()=>{});
  return fileId;
}

/* ================= ASOSIY ================= */
(async () => {

  if (STATS) {
    const { rows } = await pool.query(
      `SELECT name, category FROM products WHERE is_active=true AND photo_id IS NULL`);
    const hit = rows.filter(r => brandRegex.test(r.name));
    const byCat = {};
    hit.forEach(r => { byCat[r.category] = (byCat[r.category]||0)+1; });
    console.log(`\n📊 Rasmsiz mahsulotlar: ${rows.length}`);
    console.log(`🏷  Brend aniqlanganlari: ${hit.length}  (${(hit.length/rows.length*100).toFixed(1)}%)\n`);
    console.log('Kategoriya bo\'yicha:');
    Object.entries(byCat).sort((a,b)=>b[1]-a[1])
      .forEach(([c,n]) => console.log(`   ${String(n).padStart(4)}  ${c}`));
    console.log('');
    await pool.end(); process.exit(0);
  }

  if (!TOKEN || !CHAT_ID) { console.error('❌ .env da ADMIN_BOT_TOKEN / ADMIN_CHAT_ID yo\'q'); process.exit(1); }

  console.log('════════════════════════════════════════════');
  console.log(` Rejim: ${DRY ? 'DRY-RUN' : 'JONLI'} | Limit: ${LIMIT} | Min: ${MIN_SCORE}`);
  console.log(` Tanlov: ${NO_FILTER ? 'hammasi' : 'faqat brendli'}${CATEGORY ? ' | '+CATEGORY : ''}`);
  console.log('════════════════════════════════════════════\n');

  const params = [];
  let sql = `SELECT id, name, category FROM products
             WHERE is_active=true AND photo_id IS NULL AND stock > 0`;
  if (!NO_FILTER) {
    params.push(BRANDS.join('|'));
    sql += ` AND name ~* $${params.length}`;
  }
  if (CATEGORY) { params.push(CATEGORY); sql += ` AND category=$${params.length}`; }
  params.push(LIMIT);
  sql += ` ORDER BY price DESC, stock DESC LIMIT $${params.length}`;

  const { rows } = await pool.query(sql, params);
  console.log(`📦 Ishlov beriladi: ${rows.length} ta\n`);
  if (!rows.length) { console.log('Mos mahsulot topilmadi.'); await pool.end(); process.exit(0); }

  let ok=0, skip=0, err=0; const found=[], missed=[];

  for (let i=0; i<rows.length; i++) {
    const p = rows[i];
    const tag = `[${String(i+1).padStart(3)}/${rows.length}]`;
    const nm = p.name.slice(0,42).padEnd(42);
    try {
      const r = await findImage(p.name, p.category);
      if (!r.ok) { console.log(`${tag} ⏭  ${nm} ${r.why}`); missed.push(p.name); skip++; }
      else if (DRY) { console.log(`${tag} 👁  ${nm} ${r.score.toFixed(2)} → ${r.title}`);
                      found.push(`${p.name}  →  ${r.title} (${r.score.toFixed(2)})`); ok++; }
      else { const fid = await urlToFileId(r.img);
             await pool.query('UPDATE products SET photo_id=$1 WHERE id=$2', [fid, p.id]);
             console.log(`${tag} ✅ ${nm} ${r.score.toFixed(2)} → ${r.title}`);
             found.push(`${p.name}  →  ${r.title} (${r.score.toFixed(2)})`); ok++; }
    } catch(e) { console.log(`${tag} ❌ ${nm} ${e.message}`); err++; }
    await sleep(DELAY_MS);
  }

  console.log('\n════════════════════════════════════════════');
  console.log(` ✅ Topildi: ${ok}   ⏭ Yo'q: ${skip}   ❌ Xato: ${err}`);
  console.log(` Samara: ${(ok/rows.length*100).toFixed(1)}%`);
  console.log('════════════════════════════════════════════');

  require('fs').writeFileSync('/root/rasm-hisobot.txt',
    `TOPILGAN (${found.length}):\n${found.join('\n')}\n\nTOPILMAGAN (${missed.length}):\n${missed.join('\n')}`,'utf8');
  console.log('📄 /root/rasm-hisobot.txt\n');

  await pool.end(); process.exit(0);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
