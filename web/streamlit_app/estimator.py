"""Live regressions of the website (standard library only).

Same formulas as section 4 of AJR_section5_results.ipynb: OLS and 2SLS with the classic variance s²(X'X)⁻¹
(2SLS: s²(X̂'X̂)⁻¹ with residuals from the actual X), s² = e'e / (N − K), and two-sided t-tests against the
critical value of the t distribution with N − K degrees of freedom. web/pages/assets/estimator.js is a line-by-line
copy; web/build_data.py checks that this file reproduces the notebook's tables and web/tests/check_estimator.js
that the JavaScript copy gives the same numbers.
"""
import math

NEO_EUROPES = "neo_europe"   # AJR's rich4 dummy: Australia, Canada, New Zealand, USA


# ------------------------------------------------------------------ small matrix algebra (K ≤ 3)
def _transpose(A):
    return [list(col) for col in zip(*A)]


def _matmul(A, B):
    Bt = _transpose(B)
    return [[sum(a * b for a, b in zip(row, col)) for col in Bt] for row in A]


def _inverse(A):
    """Gauss-Jordan elimination with partial pivoting; raises ValueError for a singular matrix."""
    n = len(A)
    M = [[float(v) for v in row] + [1.0 if i == j else 0.0 for j in range(n)] for i, row in enumerate(A)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(M[r][c]))
        if abs(M[p][c]) < 1e-12:
            raise ValueError("singular matrix")
        M[c], M[p] = M[p], M[c]
        piv = M[c][c]
        M[c] = [v / piv for v in M[c]]
        for r in range(n):
            if r != c:
                f = M[r][c]
                M[r] = [a - f * b for a, b in zip(M[r], M[c])]
    return [row[n:] for row in M]


def _col(v):
    return [[x] for x in v]


# ------------------------------------------------------------------ estimators
def ols(y, X):
    """OLS with V = s²(X'X)⁻¹, s² = e'e / (N − K); also R² (for the fitted lines of the figures)."""
    Xt = _transpose(X)
    A = _inverse(_matmul(Xt, X))
    b = [r[0] for r in _matmul(A, _matmul(Xt, _col(y)))]
    e = [yi - sum(bj * xj for bj, xj in zip(b, xi)) for yi, xi in zip(y, X)]
    N, K = len(X), len(X[0])
    s2 = sum(v * v for v in e) / (N - K)
    ybar = sum(y) / N
    tss = sum((v - ybar) ** 2 for v in y)
    return {"b": b, "se": [math.sqrt(s2 * A[j][j]) for j in range(K)], "N": N, "df": N - K,
            "r2": 1 - sum(v * v for v in e) / tss if tss > 0 else float("nan")}


def tsls(y, X, Z):
    """2SLS: b = (X̂'X̂)⁻¹X̂'y with X̂ = Z(Z'Z)⁻¹Z'X; V = s²(X̂'X̂)⁻¹, s² = e'e / (N − K), e = y − Xb."""
    Zt = _transpose(Z)
    Xh = _matmul(Z, _matmul(_inverse(_matmul(Zt, Z)), _matmul(Zt, X)))
    Xht = _transpose(Xh)
    A = _inverse(_matmul(Xht, Xh))
    b = [r[0] for r in _matmul(A, _matmul(Xht, _col(y)))]
    e = [yi - sum(bj * xj for bj, xj in zip(b, xi)) for yi, xi in zip(y, X)]   # residuals use the actual X
    N, K = len(X), len(X[0])
    s2 = sum(v * v for v in e) / (N - K)
    return {"b": b, "se": [math.sqrt(s2 * A[j][j]) for j in range(K)], "N": N, "df": N - K}


def estimate(rows, y_of, controls=()):
    """2SLS of y on avexpr (instrument: log settler mortality), its first stage and OLS, with the same controls.
    Rows with a missing value are dropped, as in the notebook."""
    def ok(r):
        return all(v is not None for v in (y_of(r), r["avexpr"], r["log_settler_mortality"], *(r[c] for c in controls)))
    d = [r for r in rows if ok(r)]
    if len(d) <= len(controls) + 3:      # K = constant + controls + avexpr; need N − K ≥ 2
        raise ValueError("not enough observations")
    W = [[1.0] + [float(r[c]) for c in controls] for r in d]
    y = [float(y_of(r)) for r in d]
    X = [w + [float(r["avexpr"])] for w, r in zip(W, d)]
    Z = [w + [float(r["log_settler_mortality"])] for w, r in zip(W, d)]
    iv, fs, ls = tsls(y, X, Z), ols([x[-1] for x in X], Z), ols(y, X)
    out = {"N": iv["N"], "df": iv["df"], "beta": iv["b"][-1], "se": iv["se"][-1],
           "fs": fs["b"][-1], "fs_se": fs["se"][-1], "F": (fs["b"][-1] / fs["se"][-1]) ** 2,
           "ols": ls["b"][-1], "ols_se": ls["se"][-1], "iso3": [r["iso3"] for r in d]}
    for j, c in enumerate(controls, start=1):
        out[f"{c}_coef"], out[f"{c}_se"] = iv["b"][j], iv["se"][j]
    return out


def t_test(est, se, crit, value=0.0):
    t = (est - value) / se
    return {"t": t, "crit": crit, "reject": abs(t) > crit}


# ------------------------------------------------------------------ the website's regression
def select(rows, opts):
    """Sample of the live regression: base or extended sample, optional exclusions, balanced for Maddison years."""
    out = []
    for r in rows:
        if opts["sample"] == "base" and r["added"]:
            continue
        if opts.get("exclude_neo") and r[NEO_EUROPES]:
            continue
        if opts.get("exclude_africa") and r["africa"]:
            continue
        if opts["year"] != "ajr" and not r["balanced"]:
            continue
        out.append(r)
    return out


def ycol(year):
    return "logpgp95" if year == "ajr" else f"y{year}"


def run(data, opts, reference):
    """opts: year ('ajr' or a year), sample ('base' | 'extended'), oil, exclude_neo, exclude_africa (bools),
    compare (None or a year). Returns the main regression with its tests and, if asked, the test of change."""
    rows = select(data["rows"], opts)
    controls = ("oil",) if opts.get("oil") else ()
    crit_of = lambda df: data["t_crit"][str(df)]
    yc = ycol(opts["year"])
    m = estimate(rows, lambda r: r[yc], controls)
    crit = crit_of(m["df"])
    m["test0"] = t_test(m["beta"], m["se"], crit)
    m["test_ref"] = t_test(m["beta"], m["se"], crit, reference)
    m["ci"] = [m["beta"] - crit * m["se"], m["beta"] + crit * m["se"]]
    if controls:
        m["test_oil"] = t_test(m["oil_coef"], m["oil_se"], crit)
    out = {"main": m, "change": None}
    s = opts.get("compare")
    if s is not None and opts["year"] != "ajr" and s != opts["year"]:
        t = opts["year"]

        def growth(r):
            a, b = r[f"y{t}"], r[f"y{s}"]
            return None if a is None or b is None else a - b
        c = estimate(rows, growth, controls)
        c["test0"] = t_test(c["beta"], c["se"], crit_of(c["df"]))
        out["change"] = c
    return out


def figure_rows(rows, flag, opts):
    """Countries of a replication figure (flag: figure1_sample or base_sample), with AJR's robustness exclusions."""
    return [r for r in rows if r[flag] and not (opts.get("exclude_neo") and r[NEO_EUROPES])
            and not (opts.get("exclude_africa") and r["africa"])]


def fit_line(rows, xcol, ycol_):
    """Bivariate OLS for the fitted line of a scatter plot."""
    d = [r for r in rows if r[xcol] is not None and r[ycol_] is not None]
    if len(d) < 3:
        raise ValueError("not enough observations")
    r = ols([float(v[ycol_]) for v in d], [[1.0, float(v[xcol])] for v in d])
    xs = [float(v[xcol]) for v in d]
    return {"a": r["b"][0], "b": r["b"][1], "se": r["se"][1], "r2": r["r2"], "N": r["N"], "x": [min(xs), max(xs)]}
