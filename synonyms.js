/**
 * synonyms.js — qidiruv uchun ko'p tilli sinonimlar
 *
 * Mijoz "молоко" deb qidirsa, "sut" va "milk" ham qidiriladi.
 * Mahsulot nomlari o'zgarmaydi — faqat qidiruv kengayadi.
 */

// Har bir qator = bitta tushuncha. Ichidagi so'zlar bir-birini almashtiradi.
const GROUPS = [
  // ── Sut mahsulotlari
  ['sut','молоко','moloko','сут'],
  ['qatiq','qaymoq','катык','каймок','сметана','smetana','сливки'],
  ['pishloq','сыр','cheese','сырок','sirok'],
  ['tvorog','творог','суzma','сузма','suzma'],
  ['kefir','кефир','ayron','айрон','айран'],
  ['yogurt','йогурт','йогурт'],
  ['sariyog','масло','maslo','butter','сариёг'],
  ['tuxum','яйцо','яйца','tuxumi','egg'],
  ['muzqaymoq','мороженое','morojniy','морожное','ice cream','эскимо','eskimo','пломбир','plombir'],

  // ── Non va pishiriq
  ['non','хлеб','xleb','bread','нон','буханка','buxanka','лепешка','patir'],
  ['baton','батон','baton'],
  ['lavash','лаваш'],
  ['pechene','печенье','печене','cookie','biscuit','бисквит'],
  ['tort','торт','cake','кекс','keks','maffin','маффин'],
  ['vafli','вафли','waffle','вафель'],
  ['sushka','сушка','сушки','баранка','baranka'],
  ['samsa','самса','somsa'],
  ['kruassan','круассан','croissant','курасан'],

  // ── Go'sht va baliq
  ['gosht',"go'sht",'мясо','myaso','meat','гушт'],
  ['tovuq','курица','kurica','куриный','chicken','товук','бройлер'],
  ['mol','говядина','говяжий','beef'],
  ['qoy','баранина','баран','lamb'],
  ['kolbasa','колбаса','kalbasa','салями','salyami','сервелат'],
  ['sosiska','сосиска','сосиски','сарделька','sardelka'],
  ['baliq','рыба','riba','fish','сельдь','seld','селедка','скумбрия','тунец','лосось','килька'],
  ['tushonka','тушёнка','тушенка','консерва','konserva'],
  ['pelmen','пельмени','pelmeni','манты','manti','чучвара','chuchvara','вареники'],
  ['muzqaymoq','мороженое','морожное','plombir','пломбир','eskimo','эскимо','рожок','стаканчик','ice cream'],
  ['somsa','самса','сомса'],
  ['lagmon','лагман','лагмон'],
  ['nagget','наггетс','нагетсы','нагетс'],
  ['chips','чипсы','чипс','lays','lay','pringles','cheetos','estrella','grizzly','hroom','snek','снек','снеки','снэк','snack'],
  ['semechka','семечки','семечка','кунгабоқар','кунгабокар','семки'],
  ['qurt','курт','қурт','kurt'],
  ['araxis','арахис'],
  ['fistashka','фисташки','фисташка','писта'],
  ['mindal','миндаль','бодом'],
  ['keshu','кешью'],
  ['suxarik','сухарики','сухарь','кириешки','гренки','grenki'],
  ['popcorn','попкорн'],

  // ── Ichimliklar
  ['suv','вода','voda','water','сув','минералка'],
  ['choy','чай','chay','tea','чойи'],
  ['kofe','кофе','coffee','кофеси','qahva','кахва'],
  ['sharbat','сок','sok','juice','нектар','nektar'],
  ['gazli','газированный','газли','gazlangan','газированная'],
  ['gazsiz','негазированный','bezgaz','без газа'],
  ['pivo','пиво','beer','shisha pivo'],
  ['energetik','энергетик','energy','энергетический'],

  // ── Sabzavot va meva
  ['kartoshka','картофель','картошка','potato','картош'],
  ['piyoz','лук','luk','onion','пиёз'],
  ['sabzi','морковь','morkov','carrot','сабзи'],
  ['pomidor','помидор','томат','tomat','tomato'],
  ['bodring','огурец','огурцы','ogurec','cucumber','бодринг'],
  ['karam','капуста','kapusta','cabbage'],
  ['sarimsoq','чеснок','chesnok','garlic'],
  ['qalampir','перец','perec','pepper','паприка','paprika'],
  ['olma','яблоко','yabloko','apple','олма'],
  ['banan','банан','banana'],
  ['limon','лимон','lemon'],
  ['apelsin','апельсин','orange','апелсин'],
  ['uzum','виноград','vinograd','grape','узум'],
  ['tarvuz','арбуз','arbuz','watermelon','карбыз'],
  ['qovun','дыня','dinya','melon','ковун'],
  ['shaftoli','персик','persik','peach','шабдалы'],
  ['nok','груша','grusha','pear'],
  ['qulupnay','клубника','klubnika','strawberry','земляника'],
  ['anor','гранат','granat','pomegranate'],
  ['yongoq',"yong'oq",'орех','orex','nut','грецкий'],
  ['mayiz','изюм','izyum','raisin'],

  // ── Yormalar
  ['guruch','рис','ris','rice','гуруч'],
  ['makaron','макароны','макарон','pasta','спагетти','spagetti','вермишель','лапша','lapsha','ugra'],
  ['un','мука','muka','flour','ун'],
  ['grechka','гречка','гречневая','grechnevaya'],
  ['gerkules','геркулес','овсянка','ovsyanka','овсяные'],
  ['loviya','фасоль','fasol','beans','нухат','нут'],
  ['mosh','маш','mash'],

  // ── Ziravor va sous
  ['tuz','соль','sol','salt','туз'],
  ['shakar','сахар','saxar','sugar','шакар','қанд','qand'],
  ['yog','масло растительное','растительное','подсолнечное','oil','ёг'],
  ['sirka','уксус','uksus','vinegar'],
  ['mayonez','майонез','mayonnaise'],
  ['ketchup','кетчуп','кечуп'],
  ['sous','соус','sauce'],
  ['zira','зира','тмин','tmin'],
  ['murch','перец чёрный','чёрный перец','черный перец'],

  // ── Shirinlik
  ['shokolad','шоколад','chocolate','шоколадный'],
  ['konfet','конфеты','конфета','candy','карамель','karamel'],
  ['saqich','жвачка','жевательная','chewing','zhvachka'],
  ['asal','мёд','мед','med','honey','асал'],
  ['murabbo','варенье','varenye','jam','джем','повидло'],
  ['halva','халва','xalva'],

  // ── Gigiyena
  ['shampun','шампунь','shampoo','шампун'],
  ['sovun','мыло','milo','soap','савун'],
  ['tish pastasi','зубная паста','зубная','toothpaste','tish'],
  ['tish chotkasi','зубная щётка','зубная щетка','щётка','щетка'],
  ['dezodorant','дезодорант','deodorant','антиперспирант'],
  ['krem','крем','cream'],
  ['taglik','подгузник','подгузники','pampers','памперс','diaper','трусик'],
  ['prokladka','прокладка','прокладки','гигиенические'],
  ['salfetka','салфетка','салфетки','napkin','влажные'],
  ['ustara','бритва','станок','razor','лезвие'],

  // ── Ro'zg'or
  ['kir yuvish','порошок','стиральный','стиральная','washing','кир кукуни'],
  ['idish yuvish','для посуды','посуды','средство для мытья'],
  ['tozalash','чистящее','очиститель','cleaner','тозалаш'],
  ['qogoz','бумага','bumaga','paper','когоз','туалетная'],
  ['paket','пакет','мешок','package','халта'],
  ['batareyka','батарейка','батарейки','battery','элемент питания'],
  ['lampochka','лампочка','лампа','лампы','bulb'],

  // ── Bolalar
  ['bola','детский','детская','детские','baby','болалар','ребенок'],
  ['oyinchoq',"o'yinchoq",'игрушка','игрушки','toy','ойинчок'],
  ['pyure','пюре','puree'],
  ['kasha','каша','porridge','ботқа'],

  // ── Hayvonlar
  ['mushuk','кошка','кошек','кошачий','cat','мушук'],
  ['it','собака','собак','собачий','dog','кучук'],
  ['korm','корм','food for pets','ozuqa'],

  // ── Kanselyariya
  ['daftar','тетрадь','тетради','notebook','дафтар'],
  ['ruchka','ручка','ручки','pen','руchka'],
  ['qalam','карандаш','pencil','калам'],
  ['albom','альбом','album'],
  ['bo yoq','краска','краски','paint','buyoq'],
];

/** So'zdan barcha sinonimlarni qaytaradi (o'zi ham ichida) */
const MAP = new Map();
for (const g of GROUPS) {
  for (const w of g) {
    const k = w.toLowerCase();
    if (!MAP.has(k)) MAP.set(k, new Set());
    g.forEach(x => MAP.get(k).add(x.toLowerCase()));
  }
}

/**
 * Qidiruv so'rovini kengaytiradi.
 * "молоко" -> ["молоко","sut","milk","moloko","сут"]
 */
function expand(query) {
  const q = String(query || '').toLowerCase().trim();
  if (!q) return [];
  const out = new Set([q]);

  // to'liq iboraga mos keladigan guruh
  if (MAP.has(q)) MAP.get(q).forEach(w => out.add(w));

  // alohida so'zlar
  q.split(/\s+/).forEach(w => {
    if (w.length < 3) return;
    if (MAP.has(w)) MAP.get(w).forEach(x => out.add(x));
    // qisman moslik: "молок" -> "молоко"
    for (const [k, set] of MAP) {
      if (k.length >= 4 && (k.startsWith(w) || w.startsWith(k))) {
        set.forEach(x => out.add(x));
        break;
      }
    }
  });

  return [...out];
}

module.exports = { expand, GROUPS };
