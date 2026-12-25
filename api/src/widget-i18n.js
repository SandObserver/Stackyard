const fs = require('node:fs');
const path = require('node:path');
const log = require('./log');

/* Keys whose value is shown to a person. Translating any other key breaks the
   lookup it takes part in. */
const TRANSLATABLE = new Set(['label', 'description', 'placeholder', 'hint', 'rowLabel']);

const _cache = new Map();

function _readCatalog(dir, widget, lang) {
  const cacheKey = widget + '\0' + lang;
  if (_cache.has(cacheKey)) return _cache.get(cacheKey);
  let out = null;
  const file = path.join(dir, 'i18n', lang + '.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    /* Null prototype: keys come from a JSON file, and an entry named
       "constructor" must not resolve to an inherited function. */
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      out = Object.assign(Object.create(null), parsed);
    } else {
      log.warn('widget catalog ignored: not an object', { widget, lang });
    }
  } catch (e) {
    if (e.code !== 'ENOENT') log.warn('widget catalog unreadable', { widget, lang, error: e.message });
  }
  _cache.set(cacheKey, out);
  return out;
}

/** The lookup for one widget in one language: active language first, then the
    widget's English, then the manifest's own text.

    @param {string} dir @param {string} widget @param {string} lang
    @returns {(value: string) => string} */
function translatorFor(dir, widget, lang) {
  const active = lang && lang !== 'en' ? _readCatalog(dir, widget, lang) : null;
  const base = _readCatalog(dir, widget, 'en');
  if (!active && !base) return value => value;
  return value => {
    const fromActive = active ? active[value] : undefined;
    if (typeof fromActive === 'string' && fromActive) return fromActive;
    const fromBase = base ? base[value] : undefined;
    if (typeof fromBase === 'string' && fromBase) return fromBase;
    return value;
  };
}

/** Copy `node`, translating every human-facing string in it. Structure, order
    and every other value are preserved exactly.

    @param {any} node @param {(value: string) => string} translate
    @returns {any} */
function translateTree(node, translate) {
  if (Array.isArray(node)) return node.map(v => translateTree(v, translate));
  if (!node || typeof node !== 'object') return node;
  /* Object.fromEntries keeps a "__proto__" key as data. Assigning it would set
     the prototype. */
  return Object.fromEntries(
    Object.entries(node).map(([k, v]) => [
      k,
      typeof v === 'string' && TRANSLATABLE.has(k) ? translate(v) : translateTree(v, translate),
    ]),
  );
}

/** @param {any} entry @param {string} dir @param {string} widget @param {string} lang */
function translateEntry(entry, dir, widget, lang) {
  return translateTree(entry, translatorFor(dir, widget, lang));
}

function _resetCache() {
  _cache.clear();
}

module.exports = { translateEntry, translateTree, translatorFor, TRANSLATABLE, _resetCache };
