# LFP / LMFP Cathode Dataset — thermo-fusion process intelligence

An **un-branded** dataset that repurposes the graphite-anode showcase for a **cathode**
prospect making **LFP + LMFP** via a **pCAM-free thermo-fusion** process. The process
spine, tunable parameters, correlations and control-limit story are modelled to mirror
that prospect's reality closely enough that the demo feels tailor-made — **without naming
the company anywhere in the shipped files.**

> **Nature of the data.** *Representative — real directional physics with synthetic lot
> values*, the same philosophy as the anode profiler. Every relationship below is signed
> and grounded in LFP/LMFP process science; the per-lot scatter is synthetic. It is a
> demonstration dataset, **not** measured production data.

---

## Files

| File | What it is |
|------|-----------|
| `dataset/generate_cathode_dataset.mjs` | Reproducible generator: factor ranges → signed physics → 49 lots → OLS fit → emits the profiler data. |
| `dataset/verify_cathode_dataset.mjs` | Asserts the emitted `window.B` satisfies the profiler engine contract. |
| `public/profiler_data_cathode.js` | **Generated.** `window.B` — factors, 3-layer regression cascade, 49 lots, presets, control limits. |
| `public/profiler_cathode.html` | The "Battery Performance" sheet (a copy of `profiler.html` with cathode labels) that renders the above. |
| `src/data_cathode.ts` | Grades (`CathodeMaterialSpec`), process spine, metrology, canvas nodes, voltage profiles. |

Regenerate & verify:

```bash
node dataset/generate_cathode_dataset.mjs   # writes public/profiler_data_cathode.js
node dataset/verify_cathode_dataset.mjs      # contract checks (must print ALL CHECKS PASSED)
```

Nothing here is wired into the running React app yet — the anode app is untouched.
Wiring it in (swap `data.ts`→`data_cathode.ts`, `profiler_data.js`→`profiler_data_cathode.js`)
is the later build step.

---

## 1. Process spine — Direct Thermo-Fusion route

Lower-purity-tolerant, pCAM-free. **No precipitation / precursor stage.**

| # | Stage | Equipment | LIMS | Notes |
|---|-------|-----------|------|-------|
| c0 | Raw feedstock | Gravimetric dosing | `RAW.FEED_INTAKE` | lower-purity / recycled inputs; impurity by ICP; Li:Fe:P (+ Mn/Fe) target |
| c1 | Blend + carbon | High-shear dry blender | `PROD.BLEND` | C:active ratio; dopant (Nb/Ti/V/Mg) for LMFP; **atomic Mn/Fe homogeneity** |
| c2 | **Thermo-fusion** | Continuous thermal-fusion module | `PROD.FUSION` | olivine ~600–780 °C; carbothermal Fe³⁺→Fe²⁺ + in-situ C; **skips pCAM** |
| c3 | **Classification** | Jet mill + air classifier | `PROD.CLASSIFY` | **narrow PSD span; fines cut ↔ yield ↔ delithiation capacity** |
| c4 | De-iron + finish | Magnetic separators | `PROD.FINISH` | magnetic FM to ppb |
| c5 | Pack | Vacuum, dehumidified | `PROD.PACK` | moisture <300 ppm; electrochemical release |

LMFP deltas (c1–c3): add Mn source; hold atomic Mn/Fe homogeneity; finer primaries;
lower/shorter fusion (~650 °C); doping + coating to suppress Mn dissolution.
Conventional routes (FePO₄ precipitation, hydrothermal) are documented alternatives, not
the modelled line.

## 2. Tunable factors (setpoints)

| Factor | Group | Unit | Min | Max | Typ |
|--------|-------|------|-----|-----|-----|
| Feedstock Purity | Feedstock | % | 95 | 99.9 | 98 |
| Impurity Load | Feedstock | ppm | 50 | 2000 | 620 |
| Li:Fe Ratio | Feedstock | — | 0.98 | 1.06 | 1.01 |
| Mn/Fe Ratio | Blend | — | 0 | 0.70 | 0.22 |
| Carbon Ratio | Blend | % | 2 | 10 | 4.6 |
| Dopant Level | Blend | mol% | 0 | 5 | 1.3 |
| Peak Temp | Thermo-Fusion | °C | 600 | 780 | 702 |
| Hold Time | Thermo-Fusion | h | 1 | 8 | 3.9 |
| Ramp Rate | Thermo-Fusion | °C/min | 2 | 15 | 7 |
| Atmosphere O₂ | Thermo-Fusion | ppm | 10 | 500 | 150 |
| Throughput | Thermo-Fusion | kg/h | 5 | 50 | 25 |
| Fines Cut Point | Classification | µm | 0.30 | 2.00 | 0.80 |
| Coarse Cut Point | Classification | µm | 5 | 25 | 15 |
| Classifier Speed | Classification | rpm | 3000 | 9000 | 6000 |
| Target D50 | Classification | µm | 0.8 | 8 | 3.0 |
| Mill Pressure | Finish | bar | 3 | 10 | 6 |
| Magnet Gauss | Finish | G | 8000 | 14000 | 11000 |

## 3. Metrology / LIMS + techniques

| Checkpoint | Anchors | Instrument | Responses |
|-----------|---------|-----------|-----------|
| Feedstock QC | c0 | ICP-OES + Karl Fischer | metal impurities, moisture, Li:Fe:P assay |
| Fusion QC | c2 | XRD + SEM + BET/TGA | phase purity & Fe₂P (XRD/Rietveld), primary D50 (SEM), Mn/Fe homogeneity (EDS), BET, carbon (TGA/Raman I_D/I_G) |
| Classification QC | c3 | Laser PSD + tap bench | D10/D50/D90, span, **yield**, tap |
| Release QC | c5 | Coin-cell cycler + EIS/GITT | 0.1C capacity, ICE, 2C rate, cycle life, compaction, magnetic FM (ppb), moisture |

## 4. Material grades (`CathodeMaterialSpec`)

| Grade | Chem | D50 µm | Comp g/cm³ | BET m²/g | C wt% | Cap mAh/g | ICE % | Avg V | Energy Wh/kg | Cycle | Mn/Fe |
|-------|------|--------|-----------|----------|-------|-----------|-------|-------|--------------|-------|-------|
| MI-LFP-Std | LFP | 1.3 | 2.42 | 9.0 | 1.4 | 157 | 94.2 | 3.42 | 537 | 5000 | 0 |
| MI-LFP-HC | LFP | 2.6 | 2.62 | 7.0 | 1.2 | 158 | 94.6 | 3.42 | 543 | 5500 | 0 |
| MI-LFP-HR | LFP | 0.9 | 2.30 | 16.0 | 3.4 | 155 | 92.0 | 3.41 | 529 | 4000 | 0 |
| MI-LFP-Eco | LFP | 1.3 | 2.40 | 9.5 | 1.6 | 154 | 93.4 | 3.42 | 527 | 4200 | 0 |
| MI-LMFP-55 | LMFP | 1.2 | 2.35 | 12.0 | 2.6 | 152 | 92.5 | 3.85 | 600 | 3000 | 0.55 |
| MI-LMFP-70 | LMFP | 1.0 | 2.33 | 13.5 | 3.0 | 150 | 91.8 | 3.95 | 620 | 2500 | 0.70 |
| MI-LMFP-HR | LMFP | 0.9 | 2.32 | 15.0 | 3.6 | 151 | 91.5 | 3.83 | 605 | 3200 | 0.55 |

All LFP capacities sit below the 170 mAh/g theoretical; LMFP energy is ~10–20% above LFP
via the higher average voltage.

## 5. Voltage profiles

- **LFP** — single flat plateau ~**3.42 V** (Fe²⁺/³⁺); dQ/dV one sharp peak.
- **LMFP** — dual plateau: **~4.05 V** (Mn²⁺/³⁺, upper SOC) + **~3.5 V** (Fe²⁺/³⁺, lower SOC);
  the Mn-plateau capacity share scales with Mn/Fe. Plateau flatness tightens with smaller
  primaries + carbon coating (less polarization) — the same particle levers as the profiler.

Point arrays live in `CATHODE_VOLTAGE_PROFILES` (`src/data_cathode.ts`).

## 6. The 3-layer correlation cascade (the engine)

`setpoints → inline gauges (L1) → EOL material props (L2) → battery outcomes (L3)`,
each a linear fit carrying `coef`, `XtXinv`, residual `s`, R², RMSE, `tcrit` so the
confidence/prediction bands, partial-residual dots and the recipe solver all work.

**Signed, mechanism-grounded relationships** (coefficients emerge from the OLS fit):

1. **Fines cut-point ↑ → yield ↓, span ↓ (tighter), BET ↓, compaction ↑, ICE ↑; capacity non-monotonic** — moderate fines removal *raises* effective capacity/ICE (less surface loss), aggressive removal *lowers* it (coarse D50 loses accessible delithiation capacity). **The headline classification tradeoff.**
2. **Impurity load ↑ → Fe₂P ↑ → capacity ↓, cycle-life ↓ — but on a deliberately *shallow* slope** (thermo-fusion tolerance = the moat).
3. **Fusion peak-T** ↑ crystallinity/capacity to a point; over-temperature → Fe₂P + grain growth → rate/capacity ↓.
4. **Mn/Fe ↑ → average voltage / energy ↑ but rate & cycle-life ↓** (LMFP); **dopant ↑ → Mn-dissolution ↓ → cycle-life ↑**.
5. **Primary size / BET ↑ → rate ↑ but compaction & ICE ↓** (nano tradeoff).

## 7. Control limits & process capability (the pain point)

Each key CTQ carries a `{target, LSL, USL}` and a **Cpk** computed from the 49-lot scatter.
A Cpk < 1.33 means the response is **not yet inside tight control** — the gap the agent is
meant to close. From the current run:

| Response | Spec (LSL–USL) | Cpk | Out-of-spec |
|----------|----------------|-----|-------------|
| Classification yield (%) | 82–100 | ~0.30 | ~10 / 49 |
| First-cycle efficiency (%) | 92–98 | ~0.22 | ~15 / 49 |
| PSD span | 0.90–1.70 | ~0.57 | ~2 / 49 |
| Compaction (g/cm³) | 2.35–2.75 | ~0.45 | ~2 / 49 |
| Reversible capacity (mAh/g) | 152–165 | ~0.51 | ~4 / 49 |
| Fe₂P (ppm) | 0–350 | ~0.74 | 0 |
| Cycle life (cyc) | 3000–7000 | ~1.30 | 0 |

*(exact values reprint on each generator run; see the generator's console summary.)*

## 8. Sources & confidence

| Claim | Source | Confidence |
|-------|--------|-----------|
| pCAM-free thermo-fusion; lower-purity feedstock; ~12% higher energy density, ~30% lower cost; continuous-flow | TechCrunch (Jun 2025), SOSV, company site, NEO Battery partnership release | High (public statements) — 12%/30% are *company* figures |
| Dominant LFP route, FePO₄ precipitation, parameter→property→performance table, KPIs (capacity, tap, compaction, BET, moisture, magnetic FM) | Attached `LFP Deep Research File.md` (cited within) | High |
| Compaction generations 2.4 / 2.5 / 2.6 g/cm³ (≥2.6 = 4th-gen); LFP practical 155–160 mAh/g (<170 theoretical); LMFP ~145–155 at 3.8–4.0 V, ~10–20% higher energy | Attached deep-research + LFP/LMFP electrochemistry literature | High |
| Narrow PSD / fines-removal balances rate vs capacity vs compaction at a yield cost; bimodal grading lifts compaction (~1.90→2.25 g/cm³) | ASME *J. Electrochem. En. Conv. Stor.* 15(4); MDPI *Crystals* 15(4) 308 (particle-size grading) | Medium–High |
| LFP flat ~3.42 V plateau; LMFP dual plateau ~3.5 V (Fe) / ~4.05–4.1 V (Mn); dQ/dV peaks | LFP/LMFP olivine electrochemistry literature | High (shape); numeric curve points are representative |
| Specific lot values, regression coefficients, Cpk | Generated (`generate_cathode_dataset.mjs`) | Synthetic-but-directional |

## 9. Field mapping to the existing anode UI

`CathodeMaterialSpec` reuses `MaterialSpec` fields **id, name, type, description, d50,
tapDensity, ssa, capacity, ice, cycleLife, decayCurve**; **drops `d002`** (graphite-only);
and **adds** `primaryD50, compaction, carbon, avgVoltage, energyDensity, mnFe, dopant,
moisture, magneticFM`. When wiring the dashboard, add the new columns to `MaterialSpecs.tsx`
and switch the `type` badge set to LFP / LMFP.

The profiler engine (`profiler_cathode.html`) hardcodes three anode-specific label arrays
that were swapped for cathode here: `MATLAB` (EOL column labels), `TOPGROUPS`, and `STEPDEF`
(step → inline-gauge map), plus `STEPGIST` / `NOTES` / footer copy.
