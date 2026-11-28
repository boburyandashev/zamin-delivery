const BASE_FEE = 10000, STEP_KG = 20, DEFAULT_KG = 1;
function unitWeight(name) {
  const s = String(name || '').toLowerCase().replace(',', '.');
  let kg = null, m;
  if ((m = s.match(/(\d+(?:\.\d+)?)\s*(kg|кг|килограмм)/))) kg = parseFloat(m[1]);
  else if ((m = s.match(/(\d+(?:\.\d+)?)\s*(l|л|litr|литр|lt)(?![a-zа-я])/))) kg = parseFloat(m[1]);
  else if ((m = s.match(/(\d+(?:\.\d+)?)\s*(gr|g|гр|г|gram|грамм)(?![a-zа-я])/))) kg = parseFloat(m[1]) / 1000;
  else if ((m = s.match(/(\d+(?:\.\d+)?)\s*(ml|мл)(?![a-zа-я])/))) kg = parseFloat(m[1]) / 1000;
  if (kg === null) return DEFAULT_KG;
  const pack = s.match(/\(?\s*(\d+)\s*(ta|шт|dona|sht)\s*\)?/) || s.match(/[x×]\s*(\d+)/);
  if (pack && /blok|блок|korobka|коробка|упак|pack|\(/.test(s)) kg *= parseInt(pack[1], 10);
  return kg;
}
function deliveryFee(totalKg) {
  return Math.max(1, Math.ceil((Number(totalKg) || 0) / STEP_KG)) * BASE_FEE;
}
module.exports = { unitWeight, deliveryFee };
