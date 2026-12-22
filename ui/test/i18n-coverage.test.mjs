/* Every catalogue value is a translation, not the English left in place. A
   value identical to English renders perfectly well, so nothing else reports
   one.

   Some values are identical on purpose. Those are listed per language, so
   adding one is a deliberate act rather than a silent gap. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'i18n');
const read = f => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
const flat = (o, p = '') =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${p}${k}.`) : [[p + k, v]]));

/* Keys whose English value is correct in that language too. */
const SAME_ON_PURPOSE = {
  'de.json': new Set([
    /* Two placeholders and a comma. */
    'widget.describeFailure',
    /* Debug, Info and the version line are written the same way in German. */
    'general.logDebug',
    'general.logInfo',
    'about.version',
    'appearance.sourceUnsplash',
    'nav.dashboard',
    'nav.dashboardTab',
    'about.support',
    'dashboard.filterApps',
    'dashboard.filterWidgets',
    'home.apps',
    'type.app',
    'type.widget',
    'app.name',
    'app.url',
    /* "System" is the German word too. */
    'pill.system',
    /* "Optional" is the German word too. */
    'app.optional',
    'app.badge',
    'app.container',
    'app.ping',
    'app.dockPill',
    'app.badgePill',
    'home.dock',
    'status.containerState',
    'widgetCfg.name',
    'general.importExport',
    /* German software says Details for this disclosure. */
    'common.details',
    /* German software says Backup, as the Backup widget does. */
    'general.backup',
    /* Colour names German writes the same way. */
    'color.info',
    'color.orange',
    'color.mint',
    'color.cyan',
    'color.indigo',
    'color.pink',
    /* A product name, alone or before an error it did not write. */
    'app.proxmox',
    'status.proxmoxFailed',
  ]),
  'es.json': new Set([
    /* Two placeholders and a comma. */
    'widget.describeFailure',
    'appearance.sourceUnsplash',
    'nav.general',
    'common.color',
    'appearance.color',
    'dashboard.filterWidgets',
    'type.widget',
    'app.url',
    'app.ping',
    'app.dockPill',
    'home.dock',
    /* A product name, alone or before an error it did not write. */
    'app.proxmox',
    'status.proxmoxFailed',
  ]),
  'fr.json': new Set([
    /* Two placeholders and a comma. */
    'widget.describeFailure',
    /* Colour and role names French writes the same way. */
    'color.accent',
    'color.danger',
    'color.info',
    'color.orange',
    'color.cyan',
    'color.indigo',
    /* "Style" is the French word too. */
    'color.style',
    /* Info and the version line are written the same way in French. */
    'general.logInfo',
    /* "Image" is the French word too. */
    'appearance.image',
    'appearance.sourceUrl',
    'about.version',
    'appearance.sourceUnsplash',
    'appearance.source',
    'about.documentation',
    'dashboard.filterWidgets',
    'type.widget',
    'app.url',
    'app.type',
    'app.ping',
    'app.badge',
    'app.secret',
    'general.proxmoxSecret',
    'app.dockPill',
    'app.badgePill',
    'home.dock',
    /* "Saturation" is the French word too. */
    'appearance.saturation',
    /* A product name, alone or before an error it did not write. */
    'app.proxmox',
    /* "Page" is the French word too. */
    'home.pageControl',
  ]),
  'fa.json': new Set(['appearance.sourceUnsplash', 'app.proxmox', 'status.proxmoxFailed']),
  'zh-Hans.json': new Set(['app.ping', 'appearance.sourceUnsplash', 'app.proxmox']),
};

const en = Object.fromEntries(flat(read('en.json')));

for (const [file, allowed] of Object.entries(SAME_ON_PURPOSE)) {
  test(`${file} translates every value that is not deliberately shared`, () => {
    const other = Object.fromEntries(flat(read(file)));
    const untranslated = Object.keys(en).filter(
      k =>
        !k.startsWith('_meta.') &&
        !/Ph$/.test(k) /* placeholders are examples */ &&
        /[A-Za-z]{3}/.test(String(en[k])) /* something translatable */ &&
        other[k] === en[k] &&
        !allowed.has(k),
    );
    assert.deepEqual(untranslated, [], `${file}: still English. Translate, or add to SAME_ON_PURPOSE with a reason.`);
  });
}

/* ── one word per concept ─────────────────────────────────────────────────── */

/* A machine translates each string on its own, so one concept comes back under
   a different word in each. A correct dictionary word is also not always the
   one shipped software uses.

   Each entry is the rejected term and what to write instead. Adding one records
   a terminology decision, so it survives the next bulk retranslation. */
const REJECTED = {
  'fa.json': [
    ['درون‌ریزی', 'وارد کردن'],
    ['برون‌بری', 'خروجی'],
    ['ابزارک', 'ویجت'],
    ['پرونده', 'فایل'],
    ['گذرواژه', 'رمز عبور'],
    ['نشانی', 'آدرس'],
    ['آزمایش', 'تست'],
    ['سامانه', 'سیستم'],
    ['پیش‌تخته', 'داشبورد'],
    ['پساکند', 'ذخیره'],
    ['نویسه', 'کاراکتر'],
    ['پورت', 'درگاه'],
    ['یکا', 'واحد'],
    ['جست‌وجو', 'جستجو'],
    ['حافظه‌شده', 'کش‌شده'],
    ['بارگیری', 'بارگذاری'],
    ['پالایش', 'فیلتر'],
    ['پالایه', 'فیلتر'],
    ['سربرگ', 'هدر'],
    ['پروکسی', 'پراکسی'],
    ['نمایه', 'پروفایل'],
    /* Product names stay in Latin, as the English catalogue writes them. */
    ['ترونس', 'TrueNAS'],
    ['آنرید', 'Unraid'],
    ['جِلی‌فین', 'Jellyfin'],
    ['امبی', 'Emby'],
    ['آنسپلش', 'Unsplash'],
    ['گیت‌هاب', 'GitHub'],
    ['داکر', 'Docker'],
  ],
  /* Abzeichen is a pinned badge or a medal. The reference locales use Badge 26
     times and Abzeichen never. Bezeichnung is what the rest of the catalogue
     calls a label. */
  'de.json': [
    ['Abzeichen', 'Badge'],
    ['Beschriftung', 'Bezeichnung'],
  ],
  /* 标记 is a mark or a verb. 徽章 is the status readout, which is what Uptime
     Kuma, a monitoring dashboard, uses throughout. 挂件 is an ornament. */
  'zh-Hans.json': [
    ['标记', '徽章'],
    ['挂件', '小组件'],
    ['仪表盘', '仪表板'],
  ],
};

const widgetCatalogues = locale => {
  const dir = path.join(DIR, '..', 'widgets');
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'i18n', locale)))
    .map(e => [
      `widgets/${e.name}/i18n/${locale}`,
      JSON.parse(fs.readFileSync(path.join(dir, e.name, 'i18n', locale), 'utf8')),
    ]);
};

for (const [file, pairs] of Object.entries(REJECTED)) {
  test(`${file} uses one agreed word per concept`, () => {
    const catalogues = [[file, read(file)], ...widgetCatalogues(file)];
    const found = [];
    for (const [name, catalogue] of catalogues) {
      for (const [key, value] of flat(catalogue)) {
        for (const [rejected, instead] of pairs) {
          if (String(value).includes(rejected)) found.push(`${name} ${key}: ${rejected} -> ${instead}`);
        }
      }
    }
    assert.deepEqual(found, [], `A term this list rules out:\n  ${found.join('\n  ')}`);
  });
}

/* Persian is written without Arabic marks or letters: no ezafe هٔ, tanvin,
   short vowels, hamza on alef, or Arabic ي ك ة ى ؤ and digits. */
const ARABIC_MARKS = /[\u0654\u06C0\u064B-\u0652\u0670\u0623\u0625\u064A\u0643\u0629\u0649\u0624\u0660-\u0669]/u;

test('fa.json uses no Arabic marks or letters', () => {
  const found = [];
  for (const [name, catalogue] of [['fa.json', read('fa.json')], ...widgetCatalogues('fa.json')]) {
    for (const [key, value] of flat(catalogue)) {
      if (ARABIC_MARKS.test(String(value))) found.push(`${name} ${key}: ${value}`);
    }
  }
  assert.deepEqual(found, [], `Arabic marks or letters in Persian text:\n  ${found.join('\n  ')}`);
});

/* Each locale's own typography and the address form chosen for it. Markup,
   placeholders and URLs are left out, since they are not prose. */
const PROSE = /\{[^}]*\}|<code>.*?<\/code>|<[^>]+>|\S+:\/\/\S+/g;
const HOUSE_STYLE = {
  'de.json': [
    ['addresses the reader as du', v => /\b(Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres|Ihnen)\b|[a-zäöüß,]\s+Sie\b/.test(v)],
    ['keeps z. B. together', v => v.includes('z. B.')],
  ],
  'es.json': [
    ['addresses the reader as tú', v => /\busted(es)?\b/i.test(v)],
    ['opens questions with ¿', v => v.includes('?') && !v.includes('¿')],
  ],
  'fr.json': [
    ['puts a no-break space before : ; ! ?', v => / [:;!?](\s|$)/.test(v)],
    ['puts a no-break space inside « »', v => /« | »/.test(v)],
    ['uses the typographic apostrophe', v => /\p{L}'\p{L}/u.test(v)],
  ],
  'zh-Hans.json': [
    ['addresses the reader as 你', v => v.includes('您')],
    ['uses full-width punctuation next to Chinese', v => /[一-鿿][,.:;?!()]|[(,:;?!][一-鿿]/.test(v)],
  ],
};

for (const [file, rules] of Object.entries(HOUSE_STYLE)) {
  test(`${file} follows its house style`, () => {
    const found = [];
    for (const [name, catalogue] of [[file, read(file)], ...widgetCatalogues(file)]) {
      for (const [key, value] of flat(catalogue)) {
        const prose = String(value).replace(PROSE, ' ');
        for (const [rule, breaks] of rules) if (breaks(prose)) found.push(`${name} ${key}: ${rule}`);
      }
    }
    assert.deepEqual(found, [], `House style broken:\n  ${found.join('\n  ')}`);
  });
}

/* ── English left inside a non-Latin catalogue ────────────────────────────── */

/* A machine translation that skips a word leaves it in English, which a scan
   can see in a non-Latin script even when the value as a whole differs from the
   source. Only the catalogues written in another script can be checked this
   way.

   ALLOWED is the vocabulary that stays in Latin script on purpose: brands,
   protocols, formats, and identifiers a reader types or sees in a config file.
   Everything is matched whole-word and case-insensitively. */
const LATIN_OK = [
  'Stackyard',
  'nas',
  'local',
  'teal',
  'Docker',
  'Unsplash',
  'Proxmox',
  'PVEAuditor',
  'GitHub',
  'Plex',
  'Homepage',
  'Dashy',
  'gethomepage',
  'JSON',
  'YAML',
  'CSS',
  'SVG',
  'PNG',
  'HTML',
  'URL',
  'URLs',
  'IP',
  'API',
  'ICMP',
  'DNS',
  'HTTP',
  'HTTPS',
  'SSL',
  'TLS',
  'PWA',
  'UI',
  'ID',
  'CPU',
  'RAM',
  'SMART',
  'RSS',
  'VPN',
  'PAT',
  'SSO',
  'Pocket',
  'Authelia',
  'Authentik',
  'OpenID',
  'Connect',
  'RSA',
  'EC',
  'Ed',
  /* The English word is what a login service's own pages show. */
  'issuer',
  'Ping',
  'Dock',
  'Iframe',
  'Referrer',
  /* The Host header name is typed, not read. */
  'Host',
  'Socket',
  'Widget',
  'http',
  'https',
  'repo',
  'ltr',
  'rtl',
  'px',
  'ms',
  'container',
  'name',
  'port',
  'server',
  'your',
  'example',
  'com',
  'app',
  'api',
  'read',
  'user',
  /* The token ID shape user@realm!name is typed, not read. */
  'realm',
  'min',
  'max',
  /* The ALLOW_PRIVATE_IPS=true assignment is typed, not read. */
  'ALLOW',
  'PRIVATE',
  'IPS',
  /* The LOG_LEVEL variable name is typed, not read. */
  'LOG',
  'LEVEL',
  'true',
  'chars',
  'rrggbb',
  /* The homepage.group Docker label is typed, not read. */
  'group',
  'autoplay',
  'fullscreen',
];
const ALLOWED = new Set(LATIN_OK.map(w => w.toLowerCase()));

for (const file of ['fa.json', 'zh-Hans.json']) {
  test(`${file} leaves no English word untranslated`, () => {
    const stray = [];
    for (const [key, value] of flat(read(file))) {
      if (key.startsWith('_meta') || /Ph$/.test(key)) continue; /* examples are literal */
      /* Markup tag names and placeholder names are not prose. */
      const prose = String(value)
        .replace(/<code>[\s\S]*?<\/code>/g, ' ') /* typed literally */
        .replace(/<\/?[a-zA-Z][a-zA-Z0-9]*\s*\/?>/g, ' ')
        .replace(/\{\w+\}/g, ' ')
        .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, ' ') /* a URL is typed, not read */;
      for (const word of prose.match(/[A-Za-z][A-Za-z']+/g) || []) {
        if (!ALLOWED.has(word.toLowerCase())) stray.push(`${key}: ${word}`);
      }
    }
    assert.deepEqual(
      stray,
      [],
      `English left in the translation. Translate it, or add the token to LATIN_OK:\n  ${stray.join('\n  ')}`,
    );
  });
}
