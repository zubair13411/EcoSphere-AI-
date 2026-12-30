"""Statistical models for BACI / Difference-in-Differences using exact NumPy/SciPy math.

Runtime environment note: statsmodels is not installed in /opt/ecosphere-py; all estimators
(OLS DiD, HC3 robust SE, CR1 cluster-robust SE, REML linear mixed-effects random-intercept model,
non-parametric Mann-Whitney/Wilcoxon, fixed-seed permutation & bootstrap tests, and autocorrelation
diagnostics) are implemented directly in exact linear algebra via NumPy and SciPy.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from scipy import optimize, stats


def _design_matrix(included: List[Dict[str, Any]]) -> Tuple[np.ndarray, np.ndarray, List[str], List[int]]:
    y = np.array([float(r["canonicalValue"]) for r in included], dtype=float)
    treated = np.array([1.0 if r["siteGroup"] == "TREATMENT" else 0.0 for r in included], dtype=float)
    after = np.array([1.0 if r["periodRole"] == "AFTER" else 0.0 for r in included], dtype=float)
    interaction = treated * after
    X = np.column_stack([np.ones(len(y)), treated, after, interaction])
    sites = [str(r["siteId"]) for r in included]
    # Unique integer cluster IDs
    uniq = sorted(set(sites))
    site_map = {s: i for i, s in enumerate(uniq)}
    clusters = [site_map[s] for s in sites]
    return X, y, sites, clusters


def _check_rank(X: np.ndarray) -> bool:
    return int(np.linalg.matrix_rank(X)) == X.shape[1]


def fit_four_cell_welch(group_info: Dict[str, Any], alpha: float = 0.05) -> Dict[str, Any]:
    """Independent 4-cell BACI estimator with Welch-Satterthwaite degrees of freedom."""
    cells = group_info["cells"]
    tb, ta, cb, ca = cells["treatment_before"], cells["treatment_after"], cells["control_before"], cells["control_after"]

    if any(c["n"] < 2 for c in (tb, ta, cb, ca)):
        return {
            "modelType": "BACI_FOUR_CELL_WELCH",
            "status": "INSUFFICIENT_DATA",
            "reason": "Each of the 4 cells (Treatment/Control × Before/After) requires at least 2 observations for variance estimation.",
            "estimate": group_info["baciEstimate"],
            "standardError": None,
            "ciLower95": None,
            "ciUpper95": None,
            "testStatistic": None,
            "degreesOfFreedom": None,
            "pValue": None,
        }

    vars_over_n = [(c["sd"] ** 2) / c["n"] for c in (tb, ta, cb, ca)]
    se_sq = sum(vars_over_n)
    se = math.sqrt(se_sq)
    est = float(group_info["baciEstimate"])

    if se <= 1e-12:
        return {
            "modelType": "BACI_FOUR_CELL_WELCH",
            "status": "DEGENERATE_ZERO_VARIANCE",
            "reason": "Zero within-cell variance detected; parametric t-test is degenerate.",
            "estimate": est,
            "standardError": 0.0,
            "ciLower95": est,
            "ciUpper95": est,
            "testStatistic": None,
            "degreesOfFreedom": None,
            "pValue": None,
        }

    denom = sum((v ** 2) / (c["n"] - 1) for v, c in zip(vars_over_n, (tb, ta, cb, ca)))
    df = (se_sq ** 2) / denom if denom > 0 else float(sum(c["n"] - 1 for c in (tb, ta, cb, ca)))
    t_stat = est / se
    p_val = float(2.0 * stats.t.sf(abs(t_stat), df))
    t_crit = float(stats.t.ppf(1.0 - alpha / 2.0, df))

    return {
        "modelType": "BACI_FOUR_CELL_WELCH",
        "status": "COMPUTED",
        "estimate": est,
        "standardError": se,
        "ciLower95": est - t_crit * se,
        "ciUpper95": est + t_crit * se,
        "testStatistic": t_stat,
        "degreesOfFreedom": df,
        "pValue": p_val,
        "assumptions": ["Independent observations within and across cells", "Allows unequal cell variances (Welch-Satterthwaite)"],
        "note": "Does not account for repeated-measures correlation within sites; prefer CLUSTER_ROBUST_DID or LMM_RANDOM_INTERCEPT when multi-site/repeated data exist.",
    }


def fit_ols_did_hc3(included: List[Dict[str, Any]], alpha: float = 0.05) -> Dict[str, Any]:
    """OLS Difference-in-Differences with classical and White HC3 heteroskedasticity-robust SEs."""
    X, y, _, _ = _design_matrix(included)
    n, k = X.shape
    if n <= k + 1 or not _check_rank(X):
        return {
            "modelType": "OLS_DID_HC3",
            "status": "INSUFFICIENT_DATA",
            "reason": f"Need full-rank 2×2 design and n > {k + 1} (got n={n}).",
        }

    XtX = X.T @ X
    XtX_inv = np.linalg.inv(XtX)
    beta = XtX_inv @ (X.T @ y)
    resid = y - X @ beta
    df = n - k

    # Classical homoskedastic covariance
    s2 = float((resid @ resid) / df)
    cov_classic = s2 * XtX_inv
    se_classic = float(math.sqrt(max(0.0, cov_classic[3, 3])))

    # HC3 robust covariance (MacKinnon & White, 1985)
    H_diag = np.sum((X @ XtX_inv) * X, axis=1)
    # Guard leverage near 1.0 to avoid divide-by-zero
    denom_h = np.maximum(1.0 - H_diag, 1e-4)
    w = (resid / denom_h) ** 2
    meat = X.T @ (X * w[:, None])
    cov_hc3 = XtX_inv @ meat @ XtX_inv
    se_hc3 = float(math.sqrt(max(0.0, cov_hc3[3, 3])))

    est = float(beta[3])
    t_stat = float(est / se_hc3) if se_hc3 > 1e-12 else None
    p_val = float(2.0 * stats.t.sf(abs(t_stat), df)) if t_stat is not None else None
    t_crit = float(stats.t.ppf(1.0 - alpha / 2.0, df))

    ss_tot = float(np.sum((y - np.mean(y)) ** 2))
    r2 = float(1.0 - (resid @ resid) / ss_tot) if ss_tot > 1e-12 else None
    adj_r2 = float(1.0 - (1.0 - r2) * (n - 1) / df) if r2 is not None and df > 0 else None

    return {
        "modelType": "OLS_DID_HC3",
        "status": "COMPUTED",
        "estimate": est,
        "standardError": se_hc3,
        "classicStandardError": se_classic,
        "ciLower95": est - t_crit * se_hc3,
        "ciUpper95": est + t_crit * se_hc3,
        "testStatistic": t_stat,
        "degreesOfFreedom": float(df),
        "pValue": p_val,
        "rSquared": r2,
        "adjustedRSquared": adj_r2,
        "coefficients": {
            "intercept": float(beta[0]),
            "treated": float(beta[1]),
            "after": float(beta[2]),
            "interaction_baci": float(beta[3]),
        },
        "residuals": resid.tolist(),
        "fitted": (X @ beta).tolist(),
        "assumptions": ["Linear additive model", "HC3 corrects heteroskedasticity but not within-site serial correlation"],
    }


def fit_cluster_robust_did(included: List[Dict[str, Any]], alpha: float = 0.05) -> Dict[str, Any]:
    """OLS DiD with Liang-Zeger / Cameron-Gelbach-Miller CR1 cluster-robust SEs by site."""
    X, y, _, clusters = _design_matrix(included)
    n, k = X.shape
    c_arr = np.array(clusters, dtype=int)
    uniq_c = np.unique(c_arr)
    G = len(uniq_c)

    if G < 3:
        return {
            "modelType": "CLUSTER_ROBUST_DID",
            "status": "INSUFFICIENT_CLUSTERS",
            "reason": f"Cluster-robust SE requires at least 3 distinct monitoring sites (found G={G}).",
            "clusterCount": G,
        }
    if n <= k + 1 or not _check_rank(X):
        return {
            "modelType": "CLUSTER_ROBUST_DID",
            "status": "INSUFFICIENT_DATA",
            "reason": f"Insufficient observations (n={n}) or rank-deficient 2×2 design.",
            "clusterCount": G,
        }

    XtX_inv = np.linalg.inv(X.T @ X)
    beta = XtX_inv @ (X.T @ y)
    resid = y - X @ beta

    meat = np.zeros((k, k), dtype=float)
    for g in uniq_c:
        mask = c_arr == g
        Xg = X[mask]
        ug = resid[mask]
        score = Xg.T @ ug
        meat += np.outer(score, score)

    # CR1 finite-sample correction factor: G/(G-1) * (n-1)/(n-k)
    scale = (G / (G - 1.0)) * ((n - 1.0) / (n - k))
    cov_cr1 = scale * (XtX_inv @ meat @ XtX_inv)
    se_cr1 = float(math.sqrt(max(0.0, cov_cr1[3, 3])))

    est = float(beta[3])
    # Conservative degrees of freedom: G - 1 (small-cluster safe)
    df = max(1, G - 1)
    t_stat = float(est / se_cr1) if se_cr1 > 1e-12 else None
    p_val = float(2.0 * stats.t.sf(abs(t_stat), df)) if t_stat is not None else None
    t_crit = float(stats.t.ppf(1.0 - alpha / 2.0, df))

    warnings = []
    if G < 10:
        warnings.append(
            f"Small number of site clusters (G={G} < 10): CR1 cluster-robust SEs may be anti-conservative; "
            "interpret p-values alongside permutation/bootstrap sensitivity checks."
        )

    return {
        "modelType": "CLUSTER_ROBUST_DID",
        "status": "COMPUTED",
        "clusterCount": int(G),
        "estimate": est,
        "standardError": se_cr1,
        "ciLower95": est - t_crit * se_cr1,
        "ciUpper95": est + t_crit * se_cr1,
        "testStatistic": t_stat,
        "degreesOfFreedom": float(df),
        "pValue": p_val,
        "warnings": warnings,
        "assumptions": ["Observations correlated within monitoring sites", "Independent errors across distinct sites"],
    }


def fit_lmm_random_intercept(included: List[Dict[str, Any]], alpha: float = 0.05) -> Dict[str, Any]:
    """Exact REML linear mixed-effects DiD model with random site intercepts via Woodbury identity."""
    X, y, _, clusters = _design_matrix(included)
    n, k = X.shape
    c_arr = np.array(clusters, dtype=int)
    uniq_c = np.unique(c_arr)
    G = len(uniq_c)

    if G < 3 or n <= G + k:
        return {
            "modelType": "LMM_RANDOM_INTERCEPT",
            "status": "INSUFFICIENT_CLUSTERS",
            "reason": f"Random-intercept mixed model requires G >= 3 sites and n > G + 4 (got G={G}, n={n}).",
            "clusterCount": int(G),
        }
    if not _check_rank(X):
        return {
            "modelType": "LMM_RANDOM_INTERCEPT",
            "status": "INSUFFICIENT_DATA",
            "reason": "Rank-deficient design matrix for 2×2 BACI structure.",
        }

    # Pre-split indices per cluster for fast exact Woodbury GLS evaluation
    groups = [np.where(c_arr == g)[0] for g in uniq_c]

    def _gls_and_reml(lam: float) -> Tuple[float, np.ndarray, np.ndarray, float]:
        # lam = sigma_u^2 / sigma_e^2 >= 0
        # For V_g = I + lam * 11^T, V_g^-1 = I - (lam / (1 + lam * n_g)) * 11^T
        # log|V_g| = log(1 + lam * n_g)
        XtVinvX = np.zeros((k, k), dtype=float)
        XtVinvy = np.zeros(k, dtype=float)
        yVinvy = 0.0
        log_det_V = 0.0
        for idx in groups:
            Xg = X[idx]
            yg = y[idx]
            ng = len(idx)
            c = lam / (1.0 + lam * ng)
            sumX = Xg.sum(axis=0)
            sumy = float(yg.sum())
            XtVinvX += (Xg.T @ Xg) - c * np.outer(sumX, sumX)
            XtVinvy += (Xg.T @ yg) - c * sumX * sumy
            yVinvy += float(yg @ yg) - c * (sumy * sumy)
            log_det_V += math.log(1.0 + lam * ng)

        XtVinvX_inv = np.linalg.inv(XtVinvX)
        beta = XtVinvX_inv @ XtVinvy
        quad = max(1e-12, float(yVinvy - beta @ XtVinvy))
        df_reml = max(1, n - k)
        sigma_e2 = quad / df_reml
        _, log_det_XtVinvX = np.linalg.slogdet(XtVinvX)
        neg_two_reml = df_reml * math.log(sigma_e2) + log_det_V + float(log_det_XtVinvX) + df_reml
        return neg_two_reml, beta, sigma_e2 * XtVinvX_inv, sigma_e2

    # Maximize REML over lam in [0, 1e4] via bounded scalar search on log1p(lam)
    opt = optimize.minimize_scalar(
        lambda t: _gls_and_reml(math.expm1(t))[0],
        bounds=(0.0, math.log1p(1e4)),
        method="bounded",
        options={"xatol": 1e-6},
    )
    lam_hat = max(0.0, math.expm1(float(opt.x)))
    neg_two_reml_hat, beta_hat, cov_beta, sigma_e2_hat = _gls_and_reml(lam_hat)
    sigma_u2_hat = lam_hat * sigma_e2_hat
    icc = float(sigma_u2_hat / (sigma_u2_hat + sigma_e2_hat)) if (sigma_u2_hat + sigma_e2_hat) > 1e-12 else 0.0

    # Also evaluate boundary lam = 0 to prevent boundary numerical miss
    neg_two_reml_zero, beta_zero, cov_zero, sigma_e2_zero = _gls_and_reml(0.0)
    if neg_two_reml_zero < neg_two_reml_hat:
        lam_hat = 0.0
        neg_two_reml_hat = neg_two_reml_zero
        beta_hat = beta_zero
        cov_beta = cov_zero
        sigma_e2_hat = sigma_e2_zero
        sigma_u2_hat = 0.0
        icc = 0.0

    est = float(beta_hat[3])
    se = float(math.sqrt(max(0.0, cov_beta[3, 3])))
    # Conservative residual degrees of freedom respecting site clustering
    df = max(1, min(n - k, G - 1 if lam_hat > 1e-4 else n - k))
    t_stat = float(est / se) if se > 1e-12 else None
    p_val = float(2.0 * stats.t.sf(abs(t_stat), df)) if t_stat is not None else None
    t_crit = float(stats.t.ppf(1.0 - alpha / 2.0, df))

    return {
        "modelType": "LMM_RANDOM_INTERCEPT",
        "status": "COMPUTED",
        "solver": "Exact profiled REML (NumPy/SciPy Woodbury GLS)",
        "clusterCount": int(G),
        "estimate": est,
        "standardError": se,
        "ciLower95": est - t_crit * se,
        "ciUpper95": est + t_crit * se,
        "testStatistic": t_stat,
        "degreesOfFreedom": float(df),
        "pValue": p_val,
        "randomEffectVariance": float(sigma_u2_hat),
        "residualVariance": float(sigma_e2_hat),
        "icc": icc,
        "remlLogLikelihood": float(-0.5 * neg_two_reml_hat),
        "coefficients": {
            "intercept": float(beta_hat[0]),
            "treated": float(beta_hat[1]),
            "after": float(beta_hat[2]),
            "interaction_baci": float(beta_hat[3]),
        },
        "assumptions": [
            "Site-level random intercept captures baseline site heterogeneity",
            "Exchangeable within-site correlation (does not model AR(1) lag decay)",
        ],
    }


def fit_nonparametric_and_resampling(
    included: List[Dict[str, Any]],
    random_seed: int = 42,
    n_perm: int = 1000,
    n_boot: int = 1000,
    alpha: float = 0.05,
) -> Dict[str, Any]:
    """Non-parametric Mann-Whitney / Wilcoxon + deterministic permutation & bootstrap BACI checks."""
    rng = np.random.default_rng(int(random_seed))

    t_b = np.array([r["canonicalValue"] for r in included if r["siteGroup"] == "TREATMENT" and r["periodRole"] == "BEFORE"], dtype=float)
    t_a = np.array([r["canonicalValue"] for r in included if r["siteGroup"] == "TREATMENT" and r["periodRole"] == "AFTER"], dtype=float)
    c_b = np.array([r["canonicalValue"] for r in included if r["siteGroup"] == "CONTROL" and r["periodRole"] == "BEFORE"], dtype=float)
    c_a = np.array([r["canonicalValue"] for r in included if r["siteGroup"] == "CONTROL" and r["periodRole"] == "AFTER"], dtype=float)

    if any(len(a) < 2 for a in (t_b, t_a, c_b, c_a)):
        return {
            "modelType": "NONPARAMETRIC_RESAMPLING",
            "status": "INSUFFICIENT_DATA",
            "reason": "Requires at least 2 observations per cell for resampling/rank tests.",
            "randomSeed": int(random_seed),
        }

    # Exact observed BACI
    obs_baci = float((np.mean(t_a) - np.mean(t_b)) - (np.mean(c_a) - np.mean(c_b)))
    obs_baci_median = float((np.median(t_a) - np.median(t_b)) - (np.median(c_a) - np.median(c_b)))

    # Stratified permutation test of the treatment x period interaction (Freedman-Lane / cell-mean residualized)
    n_perm = min(max(200, int(n_perm)), 5000)
    n_boot = min(max(200, int(n_boot)), 5000)

    vals = np.array([r["canonicalValue"] for r in included], dtype=float)
    treated = np.array([1 if r["siteGroup"] == "TREATMENT" else 0 for r in included], dtype=int)
    after = np.array([1 if r["periodRole"] == "AFTER" else 0 for r in included], dtype=int)

    # Residualize main effects for approximate permutation p-value of interaction (Freedman-Lane)
    X_main = np.column_stack([np.ones(len(vals)), treated, after])
    beta_main, _, _, _ = np.linalg.lstsq(X_main, vals, rcond=None)
    resid_main = vals - X_main @ beta_main
    y_hat_main = X_main @ beta_main

    X_full = np.column_stack([X_main, treated * after])
    XtX_inv = np.linalg.inv(X_full.T @ X_full)
    t_row = XtX_inv[3, :] @ X_full.T

    def _fast_baci(y_vec: np.ndarray) -> float:
        return float(t_row @ y_vec)

    obs_stat = abs(_fast_baci(vals))
    exceed = 0
    for _ in range(n_perm):
        perm_resid = rng.permutation(resid_main)
        y_perm = y_hat_main + perm_resid
        if abs(_fast_baci(y_perm)) >= obs_stat - 1e-12:
            exceed += 1
    perm_p = float((exceed + 1) / (n_perm + 1))

    # Stratified bootstrap within each of the 4 cells (preserving cell counts)
    boot_ests = np.empty(n_boot, dtype=float)
    for b in range(n_boot):
        s_tb = rng.choice(t_b, size=len(t_b), replace=True)
        s_ta = rng.choice(t_a, size=len(t_a), replace=True)
        s_cb = rng.choice(c_b, size=len(c_b), replace=True)
        s_ca = rng.choice(c_a, size=len(c_a), replace=True)
        boot_ests[b] = (np.mean(s_ta) - np.mean(s_tb)) - (np.mean(s_ca) - np.mean(s_cb))

    lo_pct = 100.0 * (alpha / 2.0)
    hi_pct = 100.0 * (1.0 - alpha / 2.0)
    boot_ci_low, boot_ci_high = np.percentile(boot_ests, [lo_pct, hi_pct])
    boot_se = float(np.std(boot_ests, ddof=1))

    # Separate Mann-Whitney U before->after checks for context (not a substitute for interaction test!)
    mw_treat = stats.mannwhitneyu(t_a, t_b, alternative="two-sided")
    mw_ctrl = stats.mannwhitneyu(c_a, c_b, alternative="two-sided")

    return {
        "modelType": "NONPARAMETRIC_RESAMPLING",
        "status": "COMPUTED",
        "randomSeed": int(random_seed),
        "nPermutations": int(n_perm),
        "nBootstrap": int(n_boot),
        "estimate": obs_baci,
        "medianBaciEstimate": obs_baci_median,
        "standardError": boot_se,
        "ciLower95": float(boot_ci_low),
        "ciUpper95": float(boot_ci_high),
        "testStatistic": float(obs_baci / boot_se) if boot_se > 1e-12 else None,
        "pValue": perm_p,
        "withinGroupRankTests": {
            "treatmentBeforeVsAfterMannWhitneyU": float(mw_treat.statistic),
            "treatmentBeforeVsAfterP": float(mw_treat.pvalue),
            "controlBeforeVsAfterMannWhitneyU": float(mw_ctrl.statistic),
            "controlBeforeVsAfterP": float(mw_ctrl.pvalue),
        },
        "note": "Freedman-Lane permutation test of the Treated × After interaction and stratified bootstrap percentile CI.",
    }


def compute_residual_diagnostics(included: List[Dict[str, Any]], residuals: Optional[List[float]]) -> Dict[str, Any]:
    """Normality (Shapiro-Wilk), heteroskedasticity (Breusch-Pagan proxy), and lag-1 autocorrelation."""
    if not residuals or len(residuals) < 4:
        return {"status": "INSUFFICIENT_DATA"}

    r = np.array(residuals, dtype=float)
    shapiro_p = None
    shapiro_w = None
    if 3 <= len(r) <= 5000 and float(np.std(r)) > 1e-12:
        sw = stats.shapiro(r)
        if math.isfinite(float(sw.statistic)) and math.isfinite(float(sw.pvalue)):
            shapiro_w = float(sw.statistic)
            shapiro_p = float(sw.pvalue)

    # Durbin-Watson / lag-1 autocorrelation ordered within each site chronologically
    sorted_idx = sorted(range(len(included)), key=lambda i: (included[i]["siteId"], included[i]["epochSeconds"]))
    num = 0.0
    den = float(np.sum(r ** 2))
    pairs_a: List[float] = []
    pairs_b: List[float] = []
    for pos in range(1, len(sorted_idx)):
        i_prev = sorted_idx[pos - 1]
        i_curr = sorted_idx[pos]
        if included[i_prev]["siteId"] == included[i_curr]["siteId"]:
            diff = r[i_curr] - r[i_prev]
            num += diff * diff
            pairs_a.append(float(r[i_prev]))
            pairs_b.append(float(r[i_curr]))

    dw = float(num / den) if den > 1e-12 and len(pairs_a) >= 2 else None
    lag1_corr = None
    if len(pairs_a) >= 4 and np.std(pairs_a) > 1e-12 and np.std(pairs_b) > 1e-12:
        cval = float(np.corrcoef(pairs_a, pairs_b)[0, 1])
        lag1_corr = cval if math.isfinite(cval) else None

    # Cell variance ratio (Levene / Brown-Forsythe test)
    groups = []
    for grp in ("TREATMENT", "CONTROL"):
        for per in ("BEFORE", "AFTER"):
            vals = [rec["canonicalValue"] for rec in included if rec["siteGroup"] == grp and rec["periodRole"] == per]
            if len(vals) >= 2:
                groups.append(vals)
    levene_p = None
    levene_stat = None
    if len(groups) == 4:
        lev = stats.levene(*groups, center="median")
        if math.isfinite(float(lev.statistic)) and math.isfinite(float(lev.pvalue)):
            levene_stat = float(lev.statistic)
            levene_p = float(lev.pvalue)

    return {
        "status": "COMPUTED",
        "shapiroWilkW": shapiro_w,
        "shapiroWilkP": shapiro_p,
        "normalityConcern": bool(shapiro_p is not None and shapiro_p < 0.05),
        "leveneStat": levene_stat,
        "leveneP": levene_p,
        "heteroskedasticityConcern": bool(levene_p is not None and levene_p < 0.05),
        "durbinWatsonWithinSite": dw,
        "lag1Autocorrelation": lag1_corr,
        "autocorrelationConcern": bool(lag1_corr is not None and abs(lag1_corr) >= 0.35),
        "note": "Diagnostic p-values flag potential assumption violations; non-significance does NOT prove assumptions hold.",
    }


def select_primary_model(
    models: Dict[str, Dict[str, Any]],
    preferred: str,
    group_info: Dict[str, Any],
) -> Tuple[str, Dict[str, Any]]:
    pref = (preferred or "AUTO").upper()
    if pref in models and models[pref].get("status") == "COMPUTED":
        return pref, models[pref]

    site_total = group_info["siteCounts"]["total"]
    # Auto selection: prefer LMM for >= 3 sites with repeated measures, else OLS HC3, else Welch
    if site_total >= 3 and models.get("LMM_RANDOM_INTERCEPT", {}).get("status") == "COMPUTED":
        return "LMM_RANDOM_INTERCEPT", models["LMM_RANDOM_INTERCEPT"]
    if models.get("OLS_DID_HC3", {}).get("status") == "COMPUTED":
        return "OLS_DID_HC3", models["OLS_DID_HC3"]
    if models.get("BACI_FOUR_CELL_WELCH", {}).get("status") == "COMPUTED":
        return "BACI_FOUR_CELL_WELCH", models["BACI_FOUR_CELL_WELCH"]
    if models.get("NONPARAMETRIC_RESAMPLING", {}).get("status") == "COMPUTED":
        return "NONPARAMETRIC_RESAMPLING", models["NONPARAMETRIC_RESAMPLING"]
    return "BACI_FOUR_CELL_WELCH", models["BACI_FOUR_CELL_WELCH"]
