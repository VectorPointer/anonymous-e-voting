#!/usr/bin/env python3
"""
plot_zk_scaling.py — ZK voting protocol: scaling graphs for state-level elections.

Usage:
    python3 scripts/plot_zk_scaling.py results/zk_scaling.csv
"""

import sys
import csv
import math
import collections
from pathlib import Path

try:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    import matplotlib.ticker as ticker
    import matplotlib.patches as mpatches
    import numpy as np
except ImportError:
    sys.exit("pip install matplotlib numpy")

# ── Palette ───────────────────────────────────────────────────────────────────
C = {
    "prove":   "#5dade2",
    "verify":  "#58d68d",
    "setup_v": "#bb8fce",
    "setup_m": "#f0b27a",
    "sum":     "#ec7063",
    "decrypt": "#f39c12",
    "grid":    "#444444",
    "ref":     "#e74c3c",
}

plt.style.use("dark_background")
plt.rcParams.update({
    "font.family":       "DejaVu Sans",
    "axes.spines.top":   False,
    "axes.spines.right": False,
    "axes.grid":         True,
    "grid.color":        "#444444",
    "grid.linewidth":    0.6,
    "grid.linestyle":    "--",
    "figure.dpi":        150,
    "figure.facecolor":  "#1e1e1e",
    "axes.facecolor":    "#1e1e1e",
    "axes.edgecolor":    "#555555",
    "text.color":        "#dddddd",
    "axes.labelcolor":   "#dddddd",
    "xtick.color":       "#aaaaaa",
    "ytick.color":       "#aaaaaa",
    "legend.facecolor":  "#2a2a2a",
    "legend.edgecolor":  "#555555",
    "savefig.facecolor": "#1e1e1e",
})

FS = dict(title=14, label=12, tick=10, legend=10, annot=9)

# ── Load / helpers ─────────────────────────────────────────────────────────────

def load(path):
    with open(path, newline="") as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        r["num_candidates"] = int(r["num_candidates"])
        r["merkle_depth"]   = int(r["merkle_depth"])
        r["max_voters"]     = int(r["max_voters"])
        r["num_voters"]     = int(r["num_voters"])
        r["iters"]          = int(r["iters"])
        r["avg_ms"]         = float(r["avg_ms"])
    return rows

def select(rows, **kw):
    for k, v in kw.items():
        rows = [r for r in rows if r[k] == v]
    return rows

def pivot_sorted(rows, xk, yk):
    pts = sorted((r[xk], r[yk]) for r in rows)
    if not pts:
        return [], []
    xs, ys = zip(*pts)
    return list(xs), list(ys)

def human(n):
    if n >= 1_000_000: return f"{n/1_000_000:.0f}M"
    if n >= 1_000:     return f"{n/1_000:.0f}K"
    return str(n)

def save(fig, path):
    if not fig.get_constrained_layout():
        fig.tight_layout()
    fig.savefig(path, dpi=150, bbox_inches="tight", facecolor=fig.get_facecolor())
    print(f"  Saved {path}")
    plt.close(fig)

def available_ks(rows, op):
    return sorted({r["num_candidates"] for r in rows if r["operation"] == op})

def closest_k(rows, op, target):
    ks = available_ks(rows, op)
    return min(ks, key=lambda k: abs(k - target)) if ks else None

# Fit linear-in-N model: t ≈ a*N  →  a = (Σ n*t) / (Σ n²)
def fit_linear(ns, ts):
    denom = sum(n**2 for n in ns)
    return sum(n*t for n, t in zip(ns, ts)) / denom if denom else 0

# Fit sqrt model: t ≈ a*√N
def fit_sqrt(ns, ts):
    denom = sum(n for n in ns)  # Σ(√n)² = Σn
    return sum(math.sqrt(n)*t for n, t in zip(ns, ts)) / denom if denom else 0

# ── Plot 1: Vote::prove time vs num_candidates ────────────────────────────────

def plot_prove_vs_candidates(rows, out_dir):
    depths = sorted({r["merkle_depth"] for r in rows if r["operation"] == "vote_prove"})
    cmap   = plt.get_cmap("Blues")
    cands  = sorted({r["num_candidates"] for r in rows if r["operation"] == "vote_prove"})

    fig, ax = plt.subplots(figsize=(10, 6))

    for i, d in enumerate(depths):
        grp = select(rows, operation="vote_prove", merkle_depth=d)
        xs, ys = pivot_sorted(grp, "num_candidates", "avg_ms")
        ys_s = [y / 1000 for y in ys]
        color = cmap(0.30 + 0.60 * i / max(len(depths) - 1, 1))
        ax.plot(xs, ys_s, "o-", color=color, linewidth=2, markersize=6,
                label=f"depth={d}  (max {human(2**d)} votantes)")

    xmax = max(cands) if cands else 20
    ax.set_xlim(left=min(cands) - 0.5 if cands else 1.5, right=xmax + 1.5)

    ax.set_xlabel("Número de candidatos  (NUM_CANDIDATES)", fontsize=FS["label"])
    ax.set_ylabel("Tiempo de Vote::prove por votante  (segundos)", fontsize=FS["label"])
    ax.set_title("Tiempo de generación de prueba ZK\nvs. número de candidatos", fontsize=FS["title"])
    ax.xaxis.set_major_locator(ticker.MaxNLocator(integer=True))
    ax.legend(fontsize=FS["legend"], loc="upper left")

    save(fig, out_dir / "01_prove_vs_candidates.png")


# ── Plot 2: Vote::prove time vs merkle_depth ──────────────────────────────────

def plot_prove_vs_depth(rows, out_dir):
    cands  = sorted({r["num_candidates"] for r in rows if r["operation"] == "vote_prove"})
    depths = sorted({r["merkle_depth"]   for r in rows if r["operation"] == "vote_prove"})
    cmap   = plt.get_cmap("Oranges")

    fig, ax = plt.subplots(figsize=(10, 6))
    ax2 = ax.twiny()

    for i, k in enumerate(cands):
        grp = select(rows, operation="vote_prove", num_candidates=k)
        xs, ys = pivot_sorted(grp, "merkle_depth", "avg_ms")
        ys_s = [y / 1000 for y in ys]
        color = cmap(0.25 + 0.65 * i / max(len(cands) - 1, 1))
        ax.plot(xs, ys_s, "o-", color=color, linewidth=2, markersize=6,
                label=f"K={k} candidatos")

    ax2.set_xlim(ax.get_xlim())
    ax2.set_xticks(depths)
    ax2.set_xticklabels([human(2**d) for d in depths], fontsize=FS["tick"] - 1)

    ax.set_xlabel("Profundidad árbol Merkle  (MERKLE_TREE_DEPTH)", fontsize=FS["label"])
    ax.set_ylabel("Tiempo de Vote::prove por votante  (segundos)", fontsize=FS["label"])
    ax.legend(fontsize=FS["legend"], loc="upper left", ncol=2)
    ax.xaxis.set_major_locator(ticker.MaxNLocator(integer=True))

    save(fig, out_dir / "02_prove_vs_depth.png")


# ── Plot 3: Tally operations vs voter count ────────────────────────────────────

def plot_tally_voters(rows, out_dir):
    fig, (ax_sum, ax_dec) = plt.subplots(1, 2, figsize=(14, 6))

    # ── Left: tally aggregation ──────────────────────────────────────────────
    sum_ks = available_ks(rows, "tally_sum")
    cmap_b = plt.get_cmap("Blues")
    for i, k in enumerate(sum_ks):
        grp  = select(rows, operation="tally_sum", num_candidates=k)
        # average across depths (sum doesn't depend on depth)
        vm   = collections.defaultdict(list)
        for r in grp:
            vm[r["num_voters"]].append(r["avg_ms"])
        xs  = sorted(vm.keys())
        ys  = [np.mean(vm[x]) / 1000 for x in xs]
        color = cmap_b(0.30 + 0.60 * i / max(len(sum_ks) - 1, 1))
        ax_sum.plot(xs, ys, "o-", color=color, linewidth=2, markersize=5,
                    label=f"K={k}")

        # extrapolate to 37M if we have enough points
        if len(xs) >= 2:
            a = fit_linear(xs, [np.mean(vm[x]) for x in xs])
            x_ext = [x for x in [5_600_000, 37_000_000] if x > max(xs)]
            if x_ext:
                y_ext = [a * x / 1000 for x in x_ext]
                ax_sum.plot(x_ext, y_ext, "x--", color=color, linewidth=1.2,
                            markersize=7, markeredgewidth=1.5, alpha=0.7)

    ax_sum.set_xscale("log")
    for n, lbl in [(5_600_000, "Cataluña\n5.6M"), (37_000_000, "España\n37M")]:
        ax_sum.axvline(n, color=C["ref"], linestyle=":", linewidth=1.2, alpha=0.7)
        ax_sum.text(n * 1.08, ax_sum.get_ylim()[1] * 0.6 if ax_sum.get_ylim()[1] > 0 else 0.01,
                    lbl, fontsize=7.5, color=C["ref"])
    ax_sum.set_xlabel("Número de votantes", fontsize=FS["label"])
    ax_sum.set_ylabel("Tiempo de agregación  (segundos)", fontsize=FS["label"])
    ax_sum.set_title("Agregación de votos cifrados\n(lineal en votantes × candidatos)", fontsize=FS["title"] - 1)
    ax_sum.legend(fontsize=8, title="Candidatos", ncol=2)
    ax_sum.xaxis.set_major_formatter(ticker.FuncFormatter(lambda x, _: human(int(x))))
    dashed = mpatches.Patch(linestyle="--", facecolor="none", edgecolor="#666", label="Extrapolado")
    measured = mpatches.Patch(facecolor="#666", label="Medido")
    ax_sum.legend(handles=[measured, dashed], fontsize=8, loc="upper left")
    # rebuild legend with both candidate lines and markers
    ax_sum.legend(fontsize=8, title="Candidatos", ncol=2)

    # ── Right: tally decrypt BSGS ────────────────────────────────────────────
    dec_ks = available_ks(rows, "tally_decrypt_sim")
    cmap_r = plt.get_cmap("Reds")
    for i, k in enumerate(dec_ks):
        grp  = select(rows, operation="tally_decrypt_sim", num_candidates=k)
        vm   = collections.defaultdict(list)
        for r in grp:
            vm[r["num_voters"]].append(r["avg_ms"])
        xs  = sorted(vm.keys())
        ys  = [np.mean(vm[x]) / 1000 for x in xs]
        color = cmap_r(0.30 + 0.60 * i / max(len(dec_ks) - 1, 1))
        ax_dec.plot(xs, ys, "o-", color=color, linewidth=2, markersize=5,
                    label=f"K={k}")

        # sqrt fit + extrapolate
        if len(xs) >= 2:
            a = fit_sqrt(xs, [np.mean(vm[x]) for x in xs])
            x_ext = [x for x in [5_600_000, 37_000_000] if x > max(xs)]
            if x_ext:
                y_ext = [a * math.sqrt(x) / 1000 for x in x_ext]
                ax_dec.plot(x_ext, y_ext, "x--", color=color, linewidth=1.2,
                            markersize=7, markeredgewidth=1.5, alpha=0.7)

    ax_dec.set_xscale("log")
    for n, lbl in [(5_600_000, "Cataluña\n5.6M"), (37_000_000, "España\n37M")]:
        ax_dec.axvline(n, color=C["ref"], linestyle=":", linewidth=1.2, alpha=0.7)
        ax_dec.text(n * 1.08, ax_dec.get_ylim()[1] * 0.6 if ax_dec.get_ylim()[1] > 0 else 0.01,
                    lbl, fontsize=7.5, color=C["ref"])
    ax_dec.set_xlabel("MAX_VOTERS en el padrón", fontsize=FS["label"])
    ax_dec.set_ylabel("Tiempo de descifrado  (segundos)", fontsize=FS["label"])
    ax_dec.set_title("Descifrado del escrutinio\n(BSGS, escala ∝ √MAX_VOTERS)", fontsize=FS["title"] - 1)
    ax_dec.legend(fontsize=8, title="Candidatos", ncol=2)
    ax_dec.xaxis.set_major_formatter(ticker.FuncFormatter(lambda x, _: human(int(x))))

    fig.suptitle("Rendimiento del escrutinio ZK — escala de elecciones estatales",
                 fontsize=FS["title"] + 1, fontweight="bold")
    save(fig, out_dir / "03_tally_voters.png")


# ── Plot 4: Summary — Spanish general election ────────────────────────────────

def plot_summary_statewide(rows, out_dir):
    TARGET_K   = 12
    TARGET_VOT = 37_000_000

    # ── prove: use measured value, scale linearly in K if needed ─────────────
    k_prove = closest_k(rows, "vote_prove", TARGET_K)
    prove_rows = select(rows, operation="vote_prove", num_candidates=k_prove)
    prove_ms_raw = np.median([r["avg_ms"] for r in prove_rows]) if prove_rows else 14000
    prove_s = prove_ms_raw / 1000 * (TARGET_K / k_prove) if k_prove else prove_ms_raw / 1000

    # ── verify: scale linearly (Groth16 verify is ~constant in K, tiny) ──────
    k_verify = closest_k(rows, "vote_verify", TARGET_K)
    verify_rows = select(rows, operation="vote_verify", num_candidates=k_verify)
    verify_ms = np.median([r["avg_ms"] for r in verify_rows]) if verify_rows else 15.0
    verify_s  = verify_ms / 1000
    # Sequential cost for all 37M voters
    verify_total_s = verify_s * TARGET_VOT

    # ── tally sum: linear fit → extrapolate to 37M voters, scale to K=12 ────
    k_sum = closest_k(rows, "tally_sum", TARGET_K)
    sum_rows = select(rows, operation="tally_sum", num_candidates=k_sum)
    vm_sum = collections.defaultdict(list)
    for r in sum_rows:
        vm_sum[r["num_voters"]].append(r["avg_ms"])
    ns_sum = sorted(vm_sum.keys())
    ts_sum = [np.mean(vm_sum[n]) for n in ns_sum]
    a_sum  = fit_linear(ns_sum, ts_sum) if ns_sum else 0
    sum_s_37m = a_sum * TARGET_VOT / 1000 * (TARGET_K / k_sum) if (a_sum and k_sum) else None

    # ── tally decrypt: sqrt fit → extrapolate to 37M, scale to K=12 ─────────
    k_dec = closest_k(rows, "tally_decrypt_sim", TARGET_K)
    dec_rows = select(rows, operation="tally_decrypt_sim", num_candidates=k_dec)
    vm_dec = collections.defaultdict(list)
    for r in dec_rows:
        vm_dec[r["num_voters"]].append(r["avg_ms"])
    ns_dec = sorted(vm_dec.keys())
    ts_dec = [np.mean(vm_dec[n]) for n in ns_dec]
    a_dec  = fit_sqrt(ns_dec, ts_dec) if ns_dec else 0
    dec_s_37m = a_dec * math.sqrt(TARGET_VOT) / 1000 * (TARGET_K / k_dec) if (a_dec and k_dec) else None

    def fmt_time(s):
        if s is None or s <= 0: return "N/A"
        if s >= 3600:  return f"{s/3600:.0f}h"
        if s >= 60:    return f"{s/60:.1f}min"
        if s >= 1:     return f"{s:.1f}s"
        return f"{s*1000:.1f}ms"

    # ── Build chart ───────────────────────────────────────────────────────────
    labels = [
        "Prueba ZK\npor votante\n(cliente)",
        "Verificación\npor voto\n(servidor)",
        "Verif. total\n37M votos\n(secuencial↑)",
        "Agregación\ncifrados\n37M votantes",
        "Descifrado\nescrutinio\n37M padrón",
    ]
    values = [
        prove_s,
        verify_s,
        verify_total_s,
        sum_s_37m or 0,
        dec_s_37m  or 0,
    ]
    colors = [C["prove"], C["verify"], "#e74c3c", C["sum"], C["decrypt"]]
    # Mark as estimated if we scaled from a different K or extrapolated
    estimated = [
        k_prove != TARGET_K,
        False,
        True,
        (k_sum != TARGET_K or (ns_sum and max(ns_sum) < TARGET_VOT)),
        (k_dec != TARGET_K or (ns_dec and max(ns_dec) < TARGET_VOT)),
    ]

    fig, ax = plt.subplots(figsize=(12, 7))
    bars = ax.bar(range(len(labels)), values, color=colors, alpha=0.85,
                  edgecolor="white", linewidth=0.5)

    for i, (bar, v, est) in enumerate(zip(bars, values, estimated)):
        if v <= 0:
            ax.text(bar.get_x() + bar.get_width()/2, 1e-3, "Sin datos",
                    ha="center", va="bottom", fontsize=8, color="#999")
            continue
        txt = fmt_time(v)
        if est:
            txt += "\n(estimado)"
        ax.text(bar.get_x() + bar.get_width()/2, v * 1.15,
                txt, ha="center", va="bottom", fontsize=9, fontweight="bold")

    ax.set_yscale("log")
    ax.set_ylim(bottom=5e-4)
    ax.set_xticks(range(len(labels)))
    ax.set_xticklabels(labels, fontsize=FS["tick"])
    ax.set_ylabel("Tiempo  (segundos, escala logarítmica)", fontsize=FS["label"])
    ax.set_title(
        f"Elecciones generales españolas — tiempos clave del protocolo ZK\n"
        f"K={TARGET_K} candidatos | {human(TARGET_VOT)} votantes | "
        f"datos medidos con K={k_prove}, extrapolados a K={TARGET_K}",
        fontsize=FS["title"],
    )

    # Annotation: verification bottleneck
    ax.annotate(
        "Cuello de botella:\n→ se paraleliza fácilmente\n(múltiples nodos verificadores)",
        xy=(2, verify_total_s),
        xytext=(3.2, verify_total_s / 3),
        fontsize=8, color="#c0392b",
        arrowprops=dict(arrowstyle="->", color="#c0392b", lw=1.2),
    )

    save(fig, out_dir / "04_summary_statewide.png")


# ── Plot 5: Heatmap — Vote::prove time (K × merkle_depth) ─────────────────────

def _label_color(cmap, norm_val):
    """Return 'black' or 'white' depending on background luminance."""
    r, g, b, _ = cmap(float(norm_val))
    L = 0.2126 * r + 0.7152 * g + 0.0722 * b
    return "black" if L > 0.45 else "white"

def plot_prove_heatmap(rows, out_dir):
    prove = [r for r in rows if r["operation"] == "vote_prove"]
    if not prove:
        return

    # Only keep K values that have all depths measured (symmetric matrix)
    all_depths = sorted({r["merkle_depth"] for r in prove})
    ks = sorted(
        k for k in {r["num_candidates"] for r in prove}
        if len([r for r in prove if r["num_candidates"] == k]) == len(all_depths)
    )
    depths = all_depths

    # Build matrix[depth_idx][k_idx] = avg_ms
    matrix = np.full((len(depths), len(ks)), np.nan)
    for r in prove:
        if r["num_candidates"] not in ks:
            continue
        ki = ks.index(r["num_candidates"])
        di = depths.index(r["merkle_depth"])
        matrix[di][ki] = r["avg_ms"]

    matrix_s = matrix / 1000  # → seconds

    vmin_abs, vmax_abs = np.nanmin(matrix_s), np.nanmax(matrix_s)
    cmap_abs = plt.get_cmap("plasma")
    norm_abs = plt.Normalize(vmin_abs, vmax_abs)

    fig, ax = plt.subplots(figsize=(9, 6), layout="constrained")

    im = ax.imshow(matrix_s, aspect="auto", cmap=cmap_abs,
                   vmin=vmin_abs, vmax=vmax_abs)
    fig.colorbar(im, ax=ax, label="Tiempo Vote::prove  (s)")

    for di in range(len(depths)):
        for ki in range(len(ks)):
            v = matrix_s[di, ki]
            if not np.isnan(v):
                ax.text(ki, di, f"{v:.2f}s", ha="center", va="center",
                        fontsize=13, fontweight="bold",
                        color=_label_color(cmap_abs, norm_abs(v)))

    ax.set_xticks(range(len(ks)))
    ax.set_xticklabels([f"K={k}" for k in ks], fontsize=FS["tick"])
    ax.set_yticks(range(len(depths)))
    ax.set_yticklabels([f"depth={d}  ({human(2**d)} votos)" for d in depths],
                       fontsize=FS["tick"] - 1)
    ax.invert_yaxis()
    ax.set_xlabel("Número de candidatos", fontsize=FS["label"])
    ax.set_ylabel("Profundidad árbol Merkle", fontsize=FS["label"])

    fig.suptitle("Mapa de calor — Vote::prove  (K × profundidad Merkle)",
                 fontsize=FS["title"] + 1, fontweight="bold")
    save(fig, out_dir / "05_prove_heatmap.png")


# ── Entry point ────────────────────────────────────────────────────────────────

def main():
    if len(sys.argv) < 2:
        sys.exit(f"Uso: {sys.argv[0]} <results/zk_scaling.csv>")

    csv_path = sys.argv[1]
    out_dir  = Path(csv_path).parent
    rows     = load(csv_path)

    ops = collections.Counter(r["operation"] for r in rows)
    ks  = sorted({r["num_candidates"] for r in rows})
    print(f"Cargadas {len(rows)} filas de {csv_path}")
    print(f"Candidatos medidos: {ks}")
    print(f"Operaciones: {dict(ops)}")
    print()

    plot_prove_vs_candidates(rows, out_dir)
    plot_prove_vs_depth(rows, out_dir)
    plot_tally_voters(rows, out_dir)
    plot_summary_statewide(rows, out_dir)
    plot_prove_heatmap(rows, out_dir)

    print("\nListo. Revisa results/ para los 5 PNGs.")

if __name__ == "__main__":
    main()
