// Checks that the JavaScript estimator of the static site gives the same numbers as the Python estimator
// (which web/build_data.py checks against the notebook). Run after the build:  node web/tests/check_estimator.js
"use strict";
const fs = require("fs");
const path = require("path");
const IV = require("../pages/assets/estimator.js");

const web = path.join(__dirname, "..");
const load = (f) => JSON.parse(fs.readFileSync(path.join(web, f), "utf8"));
const data = load("pages/data/regression.json");
const countries = load("pages/data/countries.json");
const expected = load("tests/expected_live.json");

let checked = 0;
const failures = [];
function compare(exp, got, where) {
  if (exp === null || typeof exp !== "object") {
    const ok = typeof exp === "number" ? Math.abs(exp - got) <= 1e-9 * Math.max(1, Math.abs(exp)) : exp === got;
    checked += 1;
    if (!ok) failures.push(`${where}: expected ${exp}, got ${got}`);
    return;
  }
  for (const k of Object.keys(exp)) compare(exp[k], got === null || got === undefined ? undefined : got[k], `${where}.${k}`);
}
const tryRun = (f) => { try { return f(); } catch (e) { return null; } };
const strip = (x) => (x ? { main: x.main, change: x.change } : null);

expected.live.forEach((c, i) =>
  compare(c.result, strip(tryRun(() => IV.run(data, c.opts, expected.reference))), `live[${i}] ${JSON.stringify(c.opts)}`));
expected.fits.forEach((c, i) =>
  compare(c.result, IV.fitLine(IV.figureRows(countries, c.flag, c.opts), "log_settler_mortality", c.y), `fits[${i}]`));

if (failures.length) {
  console.error(`${failures.length} of ${checked} values differ:\n` + failures.slice(0, 20).join("\n"));
  process.exit(1);
}
console.log(`OK: the JavaScript estimator reproduces all ${checked} values of the Python estimator ` +
            `(${expected.live.length} regressions, ${expected.fits.length} fitted lines).`);
