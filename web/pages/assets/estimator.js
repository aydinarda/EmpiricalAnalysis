// Live regressions of the website: a line-by-line copy of web/streamlit_app/estimator.py (see there for the formulas:
// OLS and 2SLS with the classic variance s²(X'X)⁻¹, s² = e'e / (N − K), t-tests against t_{N−K}(0.975)).
// web/tests/check_estimator.js checks that it gives the same numbers as the Python version.
"use strict";

const IV = (() => {
  const NEO_EUROPES = "neo_europe"; // AJR's rich4 dummy: Australia, Canada, New Zealand, USA

  // ---------------------------------------------------------------- small matrix algebra (K ≤ 3)
  const transpose = (A) => A[0].map((_, j) => A.map((row) => row[j]));
  const matmul = (A, B) => {
    const Bt = transpose(B);
    return A.map((row) => Bt.map((col) => row.reduce((s, a, k) => s + a * col[k], 0)));
  };
  function inverse(A) {
    const n = A.length;
    let M = A.map((row, i) => row.map(Number).concat(Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) throw new Error("singular matrix");
      [M[c], M[p]] = [M[p], M[c]];
      const piv = M[c][c];
      M[c] = M[c].map((v) => v / piv);
      for (let r = 0; r < n; r++) {
        if (r !== c) {
          const f = M[r][c];
          M[r] = M[r].map((a, k) => a - f * M[c][k]);
        }
      }
    }
    return M.map((row) => row.slice(n));
  }
  const col = (v) => v.map((x) => [x]);
  const sum = (v) => v.reduce((s, x) => s + x, 0);

  // ---------------------------------------------------------------- estimators
  function ols(y, X) {
    const Xt = transpose(X);
    const A = inverse(matmul(Xt, X));
    const b = matmul(A, matmul(Xt, col(y))).map((r) => r[0]);
    const e = y.map((yi, i) => yi - b.reduce((s, bj, j) => s + bj * X[i][j], 0));
    const N = X.length, K = X[0].length;
    const s2 = sum(e.map((v) => v * v)) / (N - K);
    const ybar = sum(y) / N;
    const tss = sum(y.map((v) => (v - ybar) ** 2));
    return { b, se: b.map((_, j) => Math.sqrt(s2 * A[j][j])), N, df: N - K,
             r2: tss > 0 ? 1 - sum(e.map((v) => v * v)) / tss : NaN };
  }

  function tsls(y, X, Z) {
    const Zt = transpose(Z);
    const Xh = matmul(Z, matmul(inverse(matmul(Zt, Z)), matmul(Zt, X)));
    const Xht = transpose(Xh);
    const A = inverse(matmul(Xht, Xh));
    const b = matmul(A, matmul(Xht, col(y))).map((r) => r[0]);
    const e = y.map((yi, i) => yi - b.reduce((s, bj, j) => s + bj * X[i][j], 0)); // residuals use the actual X
    const N = X.length, K = X[0].length;
    const s2 = sum(e.map((v) => v * v)) / (N - K);
    return { b, se: b.map((_, j) => Math.sqrt(s2 * A[j][j])), N, df: N - K };
  }

  const isNum = (v) => v !== null && v !== undefined;

  function estimate(rows, yOf, controls = []) {
    const d = rows.filter((r) => [yOf(r), r.avexpr, r.log_settler_mortality, ...controls.map((c) => r[c])].every(isNum));
    if (d.length <= controls.length + 3) throw new Error("not enough observations");
    const W = d.map((r) => [1].concat(controls.map((c) => Number(r[c]))));
    const y = d.map((r) => Number(yOf(r)));
    const X = W.map((w, i) => w.concat([Number(d[i].avexpr)]));
    const Z = W.map((w, i) => w.concat([Number(d[i].log_settler_mortality)]));
    const iv = tsls(y, X, Z), fs = ols(X.map((x) => x[x.length - 1]), Z), ls = ols(y, X);
    const k = X[0].length - 1;
    const out = { N: iv.N, df: iv.df, beta: iv.b[k], se: iv.se[k], fs: fs.b[k], fs_se: fs.se[k],
                  F: (fs.b[k] / fs.se[k]) ** 2, ols: ls.b[k], ols_se: ls.se[k], iso3: d.map((r) => r.iso3) };
    controls.forEach((c, j) => { out[`${c}_coef`] = iv.b[j + 1]; out[`${c}_se`] = iv.se[j + 1]; });
    return out;
  }

  const tTest = (est, se, crit, value = 0) => {
    const t = (est - value) / se;
    return { t, crit, reject: Math.abs(t) > crit };
  };

  // ---------------------------------------------------------------- the website's regression
  function select(rows, opts) {
    return rows.filter((r) => !(opts.sample === "base" && r.added) && !(opts.exclude_neo && r[NEO_EUROPES]) &&
      !(opts.exclude_africa && r.africa) && !(opts.year !== "ajr" && !r.balanced));
  }

  const ycol = (year) => (year === "ajr" ? "logpgp95" : `y${year}`);

  function run(data, opts, reference) {
    const rows = select(data.rows, opts);
    const controls = opts.oil ? ["oil"] : [];
    const critOf = (df) => data.t_crit[String(df)];
    const yc = ycol(opts.year);
    const m = estimate(rows, (r) => r[yc], controls);
    const crit = critOf(m.df);
    m.test0 = tTest(m.beta, m.se, crit);
    m.test_ref = tTest(m.beta, m.se, crit, reference);
    m.ci = [m.beta - crit * m.se, m.beta + crit * m.se];
    if (controls.length) m.test_oil = tTest(m.oil_coef, m.oil_se, crit);
    const out = { main: m, change: null };
    const s = opts.compare;
    if (s !== null && s !== undefined && opts.year !== "ajr" && s !== opts.year) {
      const t = opts.year;
      const growth = (r) => (isNum(r[`y${t}`]) && isNum(r[`y${s}`]) ? r[`y${t}`] - r[`y${s}`] : null);
      const c = estimate(rows, growth, controls);
      c.test0 = tTest(c.beta, c.se, critOf(c.df));
      out.change = c;
    }
    return out;
  }

  function figureRows(rows, flag, opts) {
    return rows.filter((r) => r[flag] && !(opts.exclude_neo && r[NEO_EUROPES]) && !(opts.exclude_africa && r.africa));
  }

  function fitLine(rows, xcol, ycolName) {
    const d = rows.filter((r) => isNum(r[xcol]) && isNum(r[ycolName]));
    if (d.length < 3) throw new Error("not enough observations");
    const r = ols(d.map((v) => Number(v[ycolName])), d.map((v) => [1, Number(v[xcol])]));
    const xs = d.map((v) => Number(v[xcol]));
    return { a: r.b[0], b: r.b[1], se: r.se[1], r2: r.r2, N: r.N, x: [Math.min(...xs), Math.max(...xs)] };
  }

  return { ols, tsls, estimate, run, select, figureRows, fitLine };
})();

if (typeof module !== "undefined") module.exports = IV; // Node (web/tests/check_estimator.js)
