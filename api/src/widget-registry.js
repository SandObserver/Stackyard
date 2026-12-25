const fs = require('fs');
const path = require('path');
const log = require('./log');
const { WIDGET_SIZES } = require('../../ui/js/limits.js');

const WIDGETS_PATH = process.env.WIDGETS_PATH || '/usr/share/nginx/html/widgets';

const MAX_PARAMS = 8;
const PARAM_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const VALID_SIZES = new Set(WIDGET_SIZES);
const VALID_CARDS = new Set(['dark', 'graphite', 'light', 'translucent']);
/* Must match GLYPH_NAMES in ui/js/widget-glyphs.js. A test compares them. */
const VALID_GLYPHS = new Set([
  'clock',
  'weather',
  'gauge',
  'shield',
  'drive',
  'archive',
  'shelf',
  'play',
  'network',
  'merge',
  'panels',
  'parcel',
  'calendar',
]);
const VALID_FIELDTYPES = new Set([
  'text',
  'secret',
  'number',
  'toggle',
  'color',
  'select',
  'multiselect',
  'picklist',
  'group',
  'object',
]);

const PRESET_COLORS = new Set([
  'red',
  'orange',
  'yellow',
  'green',
  'mint',
  'teal',
  'cyan',
  'blue',
  'indigo',
  'purple',
  'pink',
  'brown',
  'gray',
]);
const MAX_PRESETS = 4;

const DOCS_URL = 'https://stackyard.sandobserver.com/docs/create-a-widget/';
const PAGE_MAX_BYTES = 2 * 1024 * 1024;
const SCRIPT_TAG = /<script\b([^>]*)>/gi;
const SCRIPT_TYPES = new Set([
  '',
  'module',
  'importmap',
  'application/ecmascript',
  'application/javascript',
  'application/x-ecmascript',
  'application/x-javascript',
  'text/ecmascript',
  'text/javascript',
  'text/javascript1.0',
  'text/javascript1.1',
  'text/javascript1.2',
  'text/javascript1.3',
  'text/javascript1.4',
  'text/javascript1.5',
  'text/jscript',
  'text/livescript',
  'text/x-ecmascript',
  'text/x-javascript',
]);
const INLINE_HANDLER = /<[a-z][^>]*[\s/"']on[a-z]+\s*=/i;
const SCRIPT_URL = /\s(?:href|src|action|formaction|xlink:href)\s*=\s*["']?\s*javascript:/i;

/** @param {string} attrs @param {string} name @returns {string | undefined} */
function attribute(attrs, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]*))`, 'i').exec(` ${attrs}`);
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined;
}

/** A script element's type, lowercased, without parameters. A language
    attribute counts when there is no type attribute.
    @param {string} attrs @returns {string} */
function scriptType(attrs) {
  const type = attribute(attrs, 'type');
  const language = attribute(attrs, 'language')?.trim();
  const value = type === undefined && language ? `text/${language}` : (type ?? '');
  return value.split(';')[0].trim().toLowerCase();
}

/** Whether a page has script a policy without 'unsafe-inline' blocks. A rough
    scan of the markup, not a parse. @param {string} page */
function hasInlineScript(page) {
  for (const [, attrs] of page.matchAll(SCRIPT_TAG)) {
    if (/\ssrc\s*=/i.test(` ${attrs}`)) continue;
    if (SCRIPT_TYPES.has(scriptType(attrs))) return true;
  }
  return INLINE_HANDLER.test(page) || SCRIPT_URL.test(page);
}

/** The entry pages of a widget that carry inline script.
    @param {string} dir @param {Record<string, any>} manifest @returns {string[]} */
function inlineScriptPages(dir, manifest) {
  const entries = manifest.views ? [...new Set(Object.values(manifest.views).map(v => v.src))] : ['index.html'];
  const base = path.resolve(dir);
  const found = [];
  for (const file of entries) {
    const full = path.resolve(base, file);
    if (!full.startsWith(base + path.sep) || !/\.html?$/i.test(file)) continue;
    try {
      if (fs.statSync(full).size > PAGE_MAX_BYTES) continue;
      if (hasInlineScript(fs.readFileSync(full, 'utf8'))) found.push(file);
    } catch {}
  }
  return found;
}

/** @type {Record<string, any> | null} */
let _registry = null;
/* Kept beside the registry, never in it. A lookup by widgetType must not
   resolve to a rejected widget. */
let _rejected = [];

/* Siblings may share a key, but only one may be visible at a time or the last
   one read silently wins. */
function _validateSiblingKeys(fields, where) {
  const errs = [];
  const counts = Object.create(null);
  for (const f of fields) {
    if (!f || typeof f.key !== 'string' || !f.key) continue;
    counts[f.key] = (counts[f.key] || 0) + 1;
  }
  const reported = new Set();
  for (const f of fields) {
    if (!f || typeof f.key !== 'string' || !f.key) continue;
    if (counts[f.key] < 2 || reported.has(f.key)) continue;
    if (fields.some(o => o && o.key === f.key && !o.showIf)) {
      errs.push(`${where}: key "${f.key}" is declared more than once, so every declaration needs a "showIf"`);
      reported.add(f.key);
    }
  }
  return errs;
}

/* Shape only. _validateShowIfTargets checks the target, which needs the whole
   sibling list. */
function _validateShowIf(f, where) {
  if (f.showIf === undefined) return [];
  const s = f.showIf;
  if (!s || typeof s !== 'object' || Array.isArray(s))
    return [`${where}: field "${f.key}" has a "showIf" that is not an object`];
  const errs = [];
  if (typeof s.field !== 'string' || !s.field) errs.push(`${where}: field "${f.key}" needs a non-empty "showIf.field"`);
  if (s.equals === undefined && s.in === undefined)
    errs.push(`${where}: field "${f.key}" "showIf" needs "equals" or "in"`);
  if (s.in !== undefined && (!Array.isArray(s.in) || !s.in.length))
    errs.push(`${where}: field "${f.key}" "showIf.in" must be a non-empty array`);
  return errs;
}

/* Conditions resolve within a sibling set. Naming a field outside it hides the
   dependant for good. */
function _validateShowIfTargets(fields, where) {
  const keys = new Set(fields.filter(f => f && typeof f.key === 'string' && f.key).map(f => f.key));
  const errs = [];
  for (const f of fields) {
    const dep = f && f.showIf && typeof f.showIf === 'object' ? f.showIf.field : undefined;
    if (typeof dep !== 'string' || !dep) continue;
    if (!keys.has(dep))
      errs.push(`${where}: field "${f.key}" has a "showIf" on "${dep}", which is not one of its sibling fields`);
    else if (dep === f.key) errs.push(`${where}: field "${f.key}" has a "showIf" on itself`);
  }
  return errs;
}

/* The form wires `searches` on top-level fields only. */
function _validateSearches(fields, where, nested) {
  const errs = [];
  for (const f of fields) {
    if (!f || f.searches === undefined) continue;
    const target = fields.find(o => o && o.key === f.searches);
    if (
      nested ||
      f.type !== 'text' ||
      f.transient !== true ||
      !target ||
      target.type !== 'select' ||
      target.variant !== undefined ||
      target.optional === true ||
      typeof target.optionsFrom !== 'string' ||
      fields.some(o => o && o !== f && o.searches === f.searches)
    )
      errs.push(
        `${where}: field "${f.key}" may set "searches" only on a top-level transient text field, to a sibling required select with "optionsFrom" that no other field searches`,
      );
  }
  return errs;
}

function _validateField(f, where, depth = 0) {
  const errs = [];
  if (!f || typeof f !== 'object') {
    errs.push(`${where}: field must be an object`);
    return errs;
  }
  if (typeof f.key !== 'string' || !f.key) errs.push(`${where}: field needs a non-empty "key"`);
  errs.push(..._validateShowIf(f, where));
  if (!VALID_FIELDTYPES.has(f.type)) errs.push(`${where}: field "${f.key}" has unknown type "${f.type}"`);
  if ((typeof f.label !== 'string' || !f.label) && f.searches === undefined)
    errs.push(`${where}: field "${f.key}" needs a "label"`);
  if (
    (f.type === 'select' || f.type === 'multiselect' || f.type === 'picklist') &&
    !Array.isArray(f.options) &&
    typeof f.optionsFrom !== 'string'
  )
    errs.push(`${where}: ${f.type} "${f.key}" needs "options" or "optionsFrom"`);
  if (Array.isArray(f.options))
    f.options.forEach((o, i) => {
      const value = o && typeof o === 'object' ? o.value : undefined;
      if (!(typeof value === 'string' || typeof value === 'number') || typeof o.label !== 'string' || !o.label)
        errs.push(`${where}: option ${i} of "${f.key}" must be an object with a "value" and a "label"`);
      if (o && typeof o === 'object' && o.hint !== undefined && (typeof o.hint !== 'string' || !o.hint))
        errs.push(`${where}: option ${i} of "${f.key}" has a "hint" that is not a non-empty string`);
    });
  if (
    f.presets !== undefined &&
    (f.type !== 'color' ||
      !Array.isArray(f.presets) ||
      !f.presets.length ||
      f.presets.length > MAX_PRESETS ||
      f.presets.some(p => !PRESET_COLORS.has(p)) ||
      new Set(f.presets).size !== f.presets.length)
  )
    errs.push(
      `${where}: field "${f.key}" may set "presets" only on a color field, to 1 to ${MAX_PRESETS} different system color names`,
    );
  if (f.link !== undefined && (f.link !== true || f.type !== 'text'))
    errs.push(`${where}: field "${f.key}" may set "link" only to true, and only on a text field`);
  if (f.type === 'object' && Array.isArray(f.fields) && f.fields.some(sf => sf && sf.link !== undefined))
    errs.push(`${where}: object "${f.key}" cannot set "link" on a field inside it`);
  if (f.type === 'picklist' && f.count === undefined && f.countBySize === undefined)
    errs.push(`${where}: picklist "${f.key}" needs "count" or "countBySize"`);
  if (f.type === 'group' || f.type === 'object') {
    if (depth > 0) {
      errs.push(`${where}: ${f.type} "${f.key}" cannot be nested inside another group or object`);
    } else if (!Array.isArray(f.fields) || !f.fields.length)
      errs.push(`${where}: ${f.type} "${f.key}" needs a non-empty "fields" array`);
    else {
      f.fields.forEach((sf, i) => errs.push(..._validateField(sf, `${where}.${f.key}[${i}]`, depth + 1)));
      errs.push(..._validateSiblingKeys(f.fields, `${where}.${f.key}`));
      errs.push(..._validateShowIfTargets(f.fields, `${where}.${f.key}`));
      errs.push(..._validateSearches(f.fields, `${where}.${f.key}`, true));
    }
  }
  return errs;
}

/* A typo in "viewField" fails silently: the widget pins to defaultView and the
   selector does nothing. */
function _validateViewField(m) {
  const errs = [];
  const fields = Array.isArray(m.fields) ? m.fields : [];
  const field = fields.find(f => f && f.key === m.viewField);
  if (!field) return [`"viewField" ("${m.viewField}") is not a declared field`];
  if (!Array.isArray(field.options)) return errs;

  const values = new Set(field.options.map(o => o && o.value).filter(v => typeof v === 'string'));
  for (const vk of Object.keys(m.views)) {
    if (!values.has(vk))
      errs.push(`view "${vk}" cannot be selected: "${m.viewField}" offers no option with that value`);
  }
  for (const v of values) {
    if (!Object.hasOwn(m.views, v)) errs.push(`"${m.viewField}" offers "${v}", which is not a declared view`);
  }
  return errs;
}

function validateManifest(name, m) {
  const errs = [];
  if (!m || typeof m !== 'object') return { errors: ['manifest is not an object'] };
  if (typeof m.name !== 'string' || !m.name) errs.push('missing "name"');
  if (m.name && m.name !== name) errs.push(`"name" ("${m.name}") must match the folder name ("${name}")`);
  if (typeof m.label !== 'string' || !m.label) errs.push('missing "label"');
  if (m.description !== undefined && (typeof m.description !== 'string' || !m.description))
    errs.push('"description" must be a non-empty string');
  if (!Array.isArray(m.sizes) || !m.sizes.length) errs.push('"sizes" must be a non-empty array');
  else
    m.sizes.forEach(s => {
      if (!VALID_SIZES.has(s)) errs.push(`unknown size "${s}"`);
    });

  if (m.card !== undefined && !VALID_CARDS.has(m.card)) errs.push(`unknown card "${m.card}"`);
  if (m.appearance !== undefined && m.appearance !== 'dark') errs.push(`unknown appearance "${m.appearance}"`);
  if (m.clear !== undefined && typeof m.clear !== 'boolean') errs.push('"clear" must be true or false');
  if (m.edge !== undefined && typeof m.edge !== 'boolean') errs.push('"edge" must be true or false');
  /* Optional. A widget that declares none keeps the size icon. */
  if (m.glyph !== undefined && !VALID_GLYPHS.has(m.glyph)) errs.push(`unknown glyph "${m.glyph}"`);

  if (m.fields !== undefined) {
    if (!Array.isArray(m.fields)) errs.push('"fields" must be an array');
    else {
      m.fields.forEach((f, i) => errs.push(..._validateField(f, `fields[${i}]`)));
      errs.push(..._validateSiblingKeys(m.fields, 'fields'));
      errs.push(..._validateShowIfTargets(m.fields, 'fields'));
      errs.push(..._validateSearches(m.fields, 'fields', false));
    }
  }

  if (m.params !== undefined) {
    if (!Array.isArray(m.params) || m.params.length > MAX_PARAMS)
      errs.push(`"params" must be an array of at most ${MAX_PARAMS} names`);
    else
      m.params.forEach((p, i) => {
        if (typeof p !== 'string' || !PARAM_NAME.test(p)) errs.push(`params[${i}] must be a query parameter name`);
        else if (p === 'endpoint') errs.push('params: "endpoint" is always passed and must not be listed');
        else if (m.params.indexOf(p) !== i) errs.push(`params: "${p}" is listed twice`);
      });
  }

  if (m.views !== undefined) {
    if (typeof m.views !== 'object' || Array.isArray(m.views) || !Object.keys(m.views).length)
      errs.push('"views" must be a non-empty object');
    else
      for (const [vk, v] of Object.entries(m.views)) {
        if (!v || typeof v !== 'object') {
          errs.push(`view "${vk}" must be an object`);
          continue;
        }
        if (typeof v.src !== 'string' || !v.src) errs.push(`view "${vk}" needs an entry file "src"`);
        if (v.label !== undefined && (typeof v.label !== 'string' || !v.label))
          errs.push(`view "${vk}" "label" must be a non-empty string`);
        if (v.card !== undefined && !VALID_CARDS.has(v.card)) errs.push(`view "${vk}" has unknown card "${v.card}"`);
        if (v.clear !== undefined && typeof v.clear !== 'boolean')
          errs.push(`view "${vk}" "clear" must be true or false`);
        if (v.edge !== undefined && typeof v.edge !== 'boolean') errs.push(`view "${vk}" "edge" must be true or false`);
        if (v.sizes !== undefined) {
          if (!Array.isArray(v.sizes) || !v.sizes.length) errs.push(`view "${vk}" "sizes" must be a non-empty array`);
          else if (Array.isArray(m.sizes)) {
            v.sizes.forEach(sz => {
              if (!m.sizes.includes(sz)) errs.push(`view "${vk}" size "${sz}" is not one of the widget's own sizes`);
            });
          }
        }
      }
  }

  if (m.viewField !== undefined || m.defaultView !== undefined) {
    const hasViews = m.views && typeof m.views === 'object' && !Array.isArray(m.views);
    if (!hasViews) errs.push('"viewField"/"defaultView" require a "views" block');
    else {
      if (m.viewField !== undefined && (typeof m.viewField !== 'string' || !m.viewField))
        errs.push('"viewField" must be a non-empty string');
      else if (typeof m.viewField === 'string') errs.push(..._validateViewField(m));
      if (m.defaultView !== undefined) {
        if (typeof m.defaultView !== 'string' || !m.defaultView) errs.push('"defaultView" must be a non-empty string');
        else if (!Object.hasOwn(m.views, m.defaultView))
          errs.push(`"defaultView" ("${m.defaultView}") is not a declared view`);
      }
    }
  }
  return { errors: errs };
}

/* Null prototype. Every caller looks a widget up by a widgetType from config,
   and on an ordinary object "constructor" answers a miss with something truthy. */
function loadRegistry() {
  const reg = Object.create(null);
  const rejected = [];
  let entries;
  try {
    entries = fs.readdirSync(WIDGETS_PATH, { withFileTypes: true });
  } catch (e) {
    log.warn('widget registry: directory not readable', { path: WIDGETS_PATH, error: e.message });
    _registry = reg;
    _rejected = rejected;
    return reg;
  }

  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const name = ent.name;
    const dir = path.join(WIDGETS_PATH, name);
    const manPath = path.join(dir, 'widget.json');
    if (!fs.existsSync(manPath)) continue;

    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(manPath, 'utf8'));
    } catch (e) {
      log.warn('widget registry: invalid JSON, skipped', { widget: name, error: e.message });
      rejected.push({ name, errors: [`widget.json is not valid JSON: ${e.message}`] });
      continue;
    }

    const { errors } = validateManifest(name, manifest);
    if (errors.length) {
      log.warn('widget registry: invalid manifest, skipped', { widget: name, errors });
      rejected.push({ name, errors });
      continue;
    }

    reg[name] = {
      manifest,
      dir,
      hasDataFn: fs.existsSync(path.join(dir, 'data.js')),
      hasDemoFn: fs.existsSync(path.join(dir, 'demo.js')),
    };

    const inline = inlineScriptPages(dir, manifest);
    if (inline.length)
      log.warn('widget registry: inline script found, the next release blocks it', {
        widget: name,
        files: inline.join(', '),
        fix: `move the script into a file next to the page, see ${DOCS_URL}`,
      });
  }

  log.debug('widget registry loaded', { count: Object.keys(reg).length, widgets: Object.keys(reg) });
  _registry = reg;
  _rejected = rejected;
  return reg;
}

function getRejected() {
  if (!_registry) loadRegistry();
  return _rejected;
}

function getRegistry() {
  return _registry ?? loadRegistry();
}

module.exports = { getRegistry, getRejected, hasInlineScript, loadRegistry, validateManifest, WIDGETS_PATH };
