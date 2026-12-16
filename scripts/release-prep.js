#!/usr/bin/env node
/* Prepares a release: dates the [Unreleased] section, adds its compare link,
   and bumps api/package.json.

   Writes files. Run it on a branch, never on the default branch.

   Usage: node scripts/release-prep.js <version> */

const fs = require('node:fs');
const path = require('node:path');
const cl = require('./changelog.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(ROOT, f), s, 'utf8');

const die = message => {
  console.error(`release-prep: ${message}`);
  process.exit(1);
};

/** @param {string} markdown @param {string} version @param {string} date */
function dateTheSection(markdown, version, date) {
  const doc = cl.parse(markdown);
  const unreleased = cl.unreleased(doc);
  if (!unreleased) die('CHANGELOG.md has no [Unreleased] section');
  if (!unreleased.sections.length) die('[Unreleased] is empty; there is nothing to release');

  const previous = cl.released(doc)[0] ?? null;
  if (previous && cl.compareVersions(version, previous.name) >= 0) {
    die(`${version} is not newer than the last release, ${previous.name}`);
  }

  const lines = markdown.split('\n');
  lines.splice(unreleased.line, 0, '', `## [${version}] - ${date}`);

  const links = cl.parse(lines.join('\n')).links;
  const unreleasedLink = links.find(l => l.name === 'Unreleased');
  if (!unreleasedLink) die('CHANGELOG.md has no [Unreleased] link definition');
  const base = `https://github.com/${cl.REPO}`;
  lines[unreleasedLink.line - 1] = `[Unreleased]: ${base}/compare/v${version}...HEAD`;
  const tail = previous ? `compare/v${previous.name}...v${version}` : `releases/tag/v${version}`;
  lines.splice(unreleasedLink.line, 0, `[${version}]: ${base}/${tail}`);

  return { markdown: lines.join('\n'), previous: previous ? previous.name : null };
}

function main(argv) {
  const version = argv[0];
  const date = new Date().toISOString().slice(0, 10);

  if (!version || !cl.parseTagName(version)) die(`"${version ?? ''}" is not a valid semantic version`);
  if (version.startsWith('v')) die('give the version without the leading v');

  const changed = dateTheSection(read('CHANGELOG.md'), version, date);

  const pkgPath = 'api/package.json';
  const pkg = read(pkgPath);
  const bumped = pkg.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`);
  if (bumped === pkg) die(`${pkgPath} has no version field to bump`);

  write('CHANGELOG.md', changed.markdown);
  write(pkgPath, bumped);

  console.error(`release-prep: ${changed.previous ?? 'first release'} -> ${version} (${date})`);
  console.log(`version=${version}`);
  console.log(`date=${date}`);
  console.log(`previous=${changed.previous ?? ''}`);
}

module.exports = { dateTheSection };

if (require.main === module) main(process.argv.slice(2));
