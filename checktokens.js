require('dotenv').config({ override: true });
const bots = {
  MIJOZ:  process.env.MIJOZ_BOT_TOKEN,
  ADMIN:  process.env.ADMIN_BOT_TOKEN,
  KURYER: process.env.KURYER_BOT_TOKEN,
};
(async () => {
  for (const k of Object.keys(bots)) {
    const t = bots[k];
    if (!t) { console.log(k.padEnd(7), '— token yoq'); continue; }
    try {
      const j = await (await fetch('https://api.telegram.org/bot' + t + '/getMe')).json();
      console.log(k.padEnd(7), j.ok ? 'OK  @' + j.result.username : 'XATO  ' + j.description);
    } catch (e) {
      console.log(k.padEnd(7), 'TARMOQ  ' + e.message);
    }
  }
})();
