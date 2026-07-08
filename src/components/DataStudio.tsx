import React, { useCallback, useEffect, useRef, useState } from "react";
import { Upload, Download, FileSpreadsheet, RefreshCw, CheckCircle2, AlertTriangle, Loader2, RotateCcw, Target } from "lucide-react";
import { buildWindowB, type DatasetInput } from "../lib/fitModels";
import { parseWorkbook, datasetToBlob, downloadBlob } from "../lib/parseWorkbook";

interface DataStudioProps {
  dataset: DatasetInput | null;   // active dataset (shared with the Plant Canvas via App)
  example: DatasetInput | null;   // pristine built-in example (for template + reset)
  onDataset: (d: DatasetInput) => void;
}
interface FitInfo { lots: number; params: number; responses: number; r2lo: number; r2hi: number; source: string; warnings: string[]; }
interface Preset { id: string; name: string; }
// one predicted-output card, streamed up from the iframe (which owns the models + baselines)
interface OutCard {
  key: string; shortName: string; name: string; group: "material" | "battery";
  value: number; ci: number; unit: string; decimals: number; delta: number; manual: boolean;
  frac: number; // 0..1 position of value within its observed range (for the mini track)
}

const fnum = (v: number, d: number) => (v == null || isNaN(v)) ? "—" : Number(v).toFixed(d);
const MAT_BLUE = "#2C63DA", BAT_PURPLE = "#7A50D8";

export default function DataStudio({ dataset, example, onDataset }: DataStudioProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const currentB = useRef<any>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);

  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("Loading dataset…");
  const [fit, setFit] = useState<FitInfo | null>(null);
  const [showWarnings, setShowWarnings] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Prediction Profiler header state (controls ported OUT of the iframe into React)
  const [presets, setPresets] = useState<Preset[]>([]);
  const [grade, setGrade] = useState("");
  // the iframe reports its content height so we can size it exactly (one page scrollbar, no inner one)
  const [iframeH, setIframeH] = useState(700);
  // predicted-output cards streamed from the iframe + sticky-condense state
  const [outputs, setOutputs] = useState<OutCard[]>([]);
  const [stuck, setStuck] = useState(false);
  const [headerH, setHeaderH] = useState(60);

  const post = useCallback((msg: any) => { iframeRef.current?.contentWindow?.postMessage(msg, "*"); }, []);

  const sendToProfiler = useCallback(() => {
    const w = iframeRef.current?.contentWindow;
    if (w && currentB.current) w.postMessage({ type: "profiler-data", B: currentB.current }, "*");
  }, []);

  // fit whenever the active dataset changes (from App: example on load, or an upload)
  useEffect(() => {
    if (!dataset) return;
    try {
      const { B, warnings } = buildWindowB(dataset);
      const modelList = Object.values<any>(B.models);
      if (!modelList.length) { setStatus("error"); setMessage("No models could be fit — check that responses have enough numeric rows."); return; }
      const r2s = modelList.map((m) => m.r2);
      currentB.current = B;
      setFit({
        lots: B.rawG.length, params: B.factspec.length, responses: modelList.length,
        r2lo: Math.min(...r2s), r2hi: Math.max(...r2s),
        source: (dataset.meta?.source as string) || "dataset",
        warnings,
      });
      setStatus("ready");
      setMessage(`Fit ${modelList.length} models from ${B.rawG.length} lots.`);
      sendToProfiler();
    } catch (e: any) {
      setStatus("error"); setMessage(e?.message || "Could not build models from this dataset.");
    }
  }, [dataset, sendToProfiler]);

  // profiler handshake + control API: the iframe reports ready/presets/active-grade/content-height/outputs
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (!d) return;
      if (d.type === "profiler-ready") { sendToProfiler(); post({ type: "request-outputs" }); }
      else if (d.type === "presets") setPresets(Array.isArray(d.list) ? d.list : []);
      else if (d.type === "preset-changed") setGrade(d.grade || "");
      else if (d.type === "profiler-height" && typeof d.h === "number") setIframeH(Math.max(200, Math.ceil(d.h)));
      else if (d.type === "outputs" && Array.isArray(d.cards)) setOutputs(d.cards as OutCard[]);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [sendToProfiler, post]);

  // measure the sticky app header so the outputs strip pins directly below it (responsive-safe)
  useEffect(() => {
    const measure = () => { const h = document.querySelector("header"); if (h) setHeaderH((h as HTMLElement).offsetHeight); };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  // sentinel IntersectionObserver: when the 1px marker above the strip leaves view (crosses the
  // header line), the strip is "stuck" → condense it. Re-created when the header height changes.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !outputs.length) return;
    const io = new IntersectionObserver(
      ([e]) => setStuck(!e.isIntersecting),
      { rootMargin: `-${headerH}px 0px 0px 0px`, threshold: 0 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [headerH, outputs.length]);

  const onFiles = useCallback(async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!/\.(xlsx|xlsm|xls)$/i.test(file.name)) { setStatus("error"); setMessage("Please upload an .xlsx workbook (use the template as a starting point)."); return; }
    setStatus("loading"); setMessage(`Reading ${file.name}…`);
    try {
      const data = await parseWorkbook(file);
      data.meta = { ...(data.meta || {}), source: file.name };
      onDataset(data); // flows back down as `dataset` → refits here AND re-derives the canvas
    } catch (e: any) {
      setStatus("error"); setMessage(e?.message || "Could not read that workbook.");
    }
  }, [onDataset]);

  const onDownloadTemplate = () => {
    const src = example || dataset;
    if (src) downloadBlob(datasetToBlob(src), "material-process-template.xlsx");
  };

  // header controls → drive the iframe over postMessage (model/solver logic stays inside the iframe)
  const onPreset = (g: string) => { setGrade(g); post({ type: "set-preset", grade: g }); };
  const onReset = () => { post({ type: "reset" }); };       // iframe echoes preset-changed('') back
  const onSolver = () => { post({ type: "open-solver" }); };

  // click a battery card → scroll the OUTER page to its Battery-Performance-Model row and flash it.
  // Same-origin, so we read the row's offset straight from the iframe document and flash it there.
  const scrollToBatteryRow = useCallback((key: string) => {
    const ifr = iframeRef.current;
    const doc = ifr?.contentDocument;
    if (!ifr || !doc) return;
    const rv = doc.getElementById("rv_" + key);
    const rl = rv?.closest("tr")?.querySelector(".rl") as HTMLElement | null;
    if (!rl) return;
    const rowTop = rl.getBoundingClientRect().top;                   // offset within the unscrolled iframe
    const stripH = stripRef.current?.offsetHeight || 72;            // land the row below the stuck strip
    const y = ifr.getBoundingClientRect().top + window.scrollY + rowTop - headerH - stripH - 14;
    window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    rl.classList.remove("rowflash"); void rl.offsetWidth; rl.classList.add("rowflash");
  }, [headerH]);

  const StatusIcon = status === "loading" ? Loader2 : status === "error" ? AlertTriangle : CheckCircle2;
  const statusColor = status === "loading" ? "text-blue-600" : status === "error" ? "text-amber-600" : "text-emerald-600";
  const isUpload = fit && fit.source !== "example" && fit.source !== "dataset";

  const materialCards = outputs.filter((c) => c.group === "material");
  const batteryCards = outputs.filter((c) => c.group === "battery");

  const deltaChip = (c: OutCard, mini: boolean) => {
    const cls = mini ? "mchip" : "po-badge";
    if (c.manual) return <span className={`${cls} man`}>manual</span>;
    if (c.delta !== 0) {
      const up = c.delta > 0;
      return <span className={`${cls} ${up ? "up" : "dn"}`}>{up ? "▲" : "▼"}{fnum(Math.abs(c.delta), c.decimals)}</span>;
    }
    return null;
  };

  return (
    <div className="w-full space-y-4">
      <style>{OUTPUTS_CSS}</style>

      {/* ── Prediction Profiler header (ported out of the iframe so it sits above the upload panel) ── */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
        <div className="flex flex-col md:flex-row md:justify-between md:items-start gap-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="text-[11px] font-bold uppercase tracking-[0.28em] bg-gradient-to-r from-teal-600 via-blue-600 to-violet-600 bg-clip-text text-transparent">Niobia</span>
              <h2 className="text-lg font-bold text-slate-900">Prediction Profiler</h2>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <label htmlFor="gradePreset" className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Grade preset</label>
            <select
              id="gradePreset"
              value={grade}
              onChange={(e) => onPreset(e.target.value)}
              className="font-mono text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-800 hover:border-slate-400 focus:border-blue-500 focus:outline-none"
            >
              <option value="">— average lot —</option>
              {presets.map((p) => <option key={p.id} value={p.id}>{p.id}{p.name ? ` — ${p.name}` : ""}</option>)}
            </select>
            <button onClick={onReset} className="inline-flex items-center gap-1.5 font-mono text-xs bg-white border border-slate-300 hover:border-slate-400 rounded-lg px-3 py-1.5 text-slate-600 transition-colors">
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
            <button onClick={onSolver} className="inline-flex items-center gap-1.5 font-mono text-xs bg-blue-50 border border-blue-500 hover:bg-blue-100 rounded-lg px-3 py-1.5 text-blue-700 font-semibold transition-colors">
              <Target className="w-3.5 h-3.5" /> Solve for a target
            </button>
          </div>
        </div>

        {/* cascade chips: setpoint → gauge → material → battery */}
        <div className="mt-3 flex items-center gap-1.5 flex-wrap text-[10.5px] font-mono tracking-wide">
          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-500">Equipment setpoint</span>
          <span className="text-slate-300 font-semibold">→</span>
          <span className="px-2.5 py-1 rounded-full" style={{ background: "#E6F6F4", color: "#0E9E92" }}>Inline gauge</span>
          <span className="text-slate-300 font-semibold">→</span>
          <span className="px-2.5 py-1 rounded-full" style={{ background: "#E9F0FD", color: MAT_BLUE }}>Final material</span>
          <span className="text-slate-300 font-semibold">→</span>
          <span className="px-2.5 py-1 rounded-full" style={{ background: "#F0EAFB", color: BAT_PURPLE }}>Battery</span>
        </div>

        <p className="mt-3 text-xs text-slate-500 leading-relaxed max-w-4xl">
          Tune the line in the <b className="text-slate-700">process panel</b> below: pick a step, move its equipment setpoints, and the change cascades forward — inline gauge → final material → battery — keeping the <b className="text-slate-700">battery model</b> and the predicted-output cards below in sync. You can also drag a <b className="text-slate-700">final-material</b> axis in the top panel to ask what battery that material would give — a what-if that leaves the recipe untouched. Start from a grade preset, then adjust.
        </p>
      </div>

      {/* ── Upload panel (now a normal in-flow section that scrolls away, not a pinned toolbar) ── */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-sm">
        <div
          className={`rounded-xl border-2 border-dashed transition-colors ${dragging ? "border-blue-500 bg-blue-50/50" : "border-slate-300 bg-white"} p-4 flex flex-col sm:flex-row sm:items-center gap-3`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); onFiles(e.dataTransfer.files); }}
        >
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-slate-900 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5 text-blue-300" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900">Upload raw process data (.xlsx)</div>
              <div className="text-[11px] text-slate-500 leading-snug">
                Drag a workbook here, or use the template. The app fits the whole predictive cascade in your browser — and the Plant Canvas rebuilds to match your process.
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold tracking-wide transition-colors">
              <Upload className="w-3.5 h-3.5" /> Choose file
              <input type="file" accept=".xlsx,.xlsm,.xls" className="hidden" onChange={(e) => onFiles(e.target.files)} />
            </label>
            <button onClick={onDownloadTemplate} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:border-slate-400 text-slate-700 text-xs font-bold tracking-wide transition-colors">
              <Download className="w-3.5 h-3.5" /> Template
            </button>
            <button onClick={() => example && onDataset(example)} title="Reload the built-in example" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:border-slate-400 text-slate-600 text-xs font-bold tracking-wide transition-colors">
              <RefreshCw className="w-3.5 h-3.5" /> Example
            </button>
          </div>
        </div>

        {/* status + fit summary */}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          <span className={`inline-flex items-center gap-1.5 font-semibold ${statusColor}`}>
            <StatusIcon className={`w-4 h-4 ${status === "loading" ? "animate-spin" : ""}`} /> {message}
          </span>
          {fit && status === "ready" && (
            <>
              <span className="text-slate-400">|</span>
              <span className="text-slate-600 font-mono">{fit.lots} lots · {fit.params} parameters · {fit.responses} models · R² {fit.r2lo.toFixed(2)}–{fit.r2hi.toFixed(2)}</span>
              {isUpload && <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100 font-semibold">{fit.source}</span>}
              {fit.warnings.length > 0 && (
                <button onClick={() => setShowWarnings((v) => !v)} className="inline-flex items-center gap-1 text-amber-700 font-semibold hover:underline">
                  <AlertTriangle className="w-3.5 h-3.5" /> {fit.warnings.length} note{fit.warnings.length > 1 ? "s" : ""}
                </button>
              )}
            </>
          )}
        </div>
        {fit && showWarnings && fit.warnings.length > 0 && (
          <ul className="mt-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-100 rounded-lg p-3 space-y-1 list-disc list-inside max-h-40 overflow-auto">
            {fit.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        )}
      </div>

      {/* ── Predicted Outputs — sticky below the app header; condenses to a wrapping bubble grid once stuck ── */}
      {outputs.length > 0 && (
        <>
          <div ref={sentinelRef} aria-hidden="true" style={{ height: 1 }} />
          <div
            ref={stripRef}
            className={`profiler-outputs ${stuck ? "stuck" : ""}`}
            style={{ position: "sticky", top: headerH, zIndex: 30 }}
          >
            {stuck ? (
              /* condensed: a WRAPPING grid of small square-ish bubbles (no horizontal scroll); the
                 group distinction is carried by the per-card accent + a tiny leading dot-chip track. */
              <div className="po-cond">
                <div className="po-chip"><span className="dot" style={{ background: MAT_BLUE }} />MAT</div>
                {materialCards.map((c) => (
                  <div key={c.key} className={`po-mini material ${c.manual ? "manual" : ""}`} title={`${c.name} — ${c.manual ? "set exactly" : `± ${fnum(c.ci, c.decimals)} ${c.unit}`}`}>
                    <div className="mnm">{c.shortName}</div>
                    <div className="mrow"><span className="mvl">{fnum(c.value, c.decimals)}</span>{deltaChip(c, true)}</div>
                  </div>
                ))}
                <div className="po-chip"><span className="dot" style={{ background: BAT_PURPLE }} />BATT</div>
                {batteryCards.map((c) => (
                  <div key={c.key} className="po-mini battery clk" title={`${c.name} — ± ${fnum(c.ci, c.decimals)} ${c.unit}`} onClick={() => scrollToBatteryRow(c.key.slice(2))}>
                    <div className="mnm">{c.shortName}</div>
                    <div className="mrow"><span className="mvl">{fnum(c.value, c.decimals)}</span>{deltaChip(c, true)}</div>
                  </div>
                ))}
              </div>
            ) : (
              /* full: two group headers + capped-width uniform cards (name → value+Δ → ±CI+unit → track) */
              <>
                <div className="po-head">
                  <span className="po-title">Predicted outputs</span>
                  <span className="po-sub">final-material properties &amp; battery performance · Δ vs the loaded preset</span>
                </div>
                <div className="po-grid">
                  <div className="po-gh" style={{ color: MAT_BLUE }}><span className="dot" style={{ background: MAT_BLUE }} />Final material properties</div>
                  {materialCards.map((c) => (
                    <div key={c.key} className={`po-card material ${c.manual ? "manual" : ""}`} title={c.name}>
                      <div className="nm">{c.shortName}</div>
                      <div className="vrow"><span className="vl">{fnum(c.value, c.decimals)}</span>{deltaChip(c, false)}</div>
                      <div className="ci">{c.manual ? "set exactly" : `± ${fnum(c.ci, c.decimals)} ${c.unit}`}</div>
                      <div className="track"><i style={{ left: `calc(${(c.frac * 100).toFixed(1)}% - 1px)`, background: c.manual ? "#C77D16" : MAT_BLUE }} /></div>
                    </div>
                  ))}
                  <div className="po-gh" style={{ color: BAT_PURPLE }}><span className="dot" style={{ background: BAT_PURPLE }} />Battery performance</div>
                  {batteryCards.map((c) => (
                    <div key={c.key} className="po-card battery clk" title={c.name} onClick={() => scrollToBatteryRow(c.key.slice(2))}>
                      <div className="nm">{c.shortName}</div>
                      <div className="vrow"><span className="vl">{fnum(c.value, c.decimals)}</span>{deltaChip(c, false)}</div>
                      <div className="ci">{`± ${fnum(c.ci, c.decimals)} ${c.unit}`}</div>
                      <div className="track"><i style={{ left: `calc(${(c.frac * 100).toFixed(1)}% - 1px)`, background: BAT_PURPLE }} /></div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}

      {/* ── The profiler iframe: auto-sized to its content, so the PAGE owns the only scrollbar ── */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <iframe
          ref={iframeRef}
          src="/profiler_app.html"
          onLoad={sendToProfiler}
          scrolling="no"
          style={{ height: `${iframeH}px` }}
          className="w-full border-none block overflow-hidden"
          title="Prediction Profiler"
        />
      </div>
    </div>
  );
}

/* Predicted-outputs styling — ports the original app's compact card density into React.
   FULL state: one grid of capped-width cards (minmax(150px,185px), justify-content:start) — cards stay
   pixel-identical, rows left-align, trailing space at the row end is intentional (no stretch). Anatomy:
   name → value+Δ → ±CI+unit → mini position track. CONDENSED state: a WRAPPING grid of small two-line
   bubbles (minmax(96px,1fr), overflow-x:hidden — never a horizontal scrollbar). */
const OUTPUTS_CSS = `
.profiler-outputs{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;box-shadow:0 1px 2px rgba(15,23,42,.04);transition:padding .18s ease, box-shadow .18s ease}
.profiler-outputs.stuck{border-radius:0;border-left-width:0;border-right-width:0;border-top-width:0;padding:8px 14px;box-shadow:0 6px 16px rgba(20,40,80,.12)}
.profiler-outputs .po-head{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:2px}
.profiler-outputs .po-title{font-size:12px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#16202E}
.profiler-outputs .po-sub{font-size:11px;color:#5E6C7D;font-variant-numeric:tabular-nums}
/* ---- full state ---- */
.profiler-outputs .po-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,185px));justify-content:start;gap:9px}
.profiler-outputs .po-gh{grid-column:1 / -1;font-size:10.5px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;display:flex;align-items:center;gap:8px;margin-top:6px}
.profiler-outputs .po-gh:first-child{margin-top:0}
.profiler-outputs .po-gh .dot{width:8px;height:8px;border-radius:50%}
.profiler-outputs .po-card{border:1px solid #e2e8f0;border-radius:11px;padding:7px 13px;position:relative;overflow:hidden;background:#fff}
.profiler-outputs .po-card.material{border-top:2px solid ${MAT_BLUE}}
.profiler-outputs .po-card.battery{border-top:2px solid ${BAT_PURPLE}}
.profiler-outputs .po-card.manual{border-color:#C77D16;background:#FDF6EB}
.profiler-outputs .po-card.clk{cursor:pointer}
.profiler-outputs .po-card.clk:hover{border-color:${BAT_PURPLE};box-shadow:0 2px 10px rgba(122,80,216,.13)}
.profiler-outputs .po-card .nm{font-size:11px;font-weight:500;color:#5E6C7D;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.profiler-outputs .po-card .vrow{display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin-top:1px}
.profiler-outputs .po-card .vl{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:19px;font-weight:600;line-height:1.05;font-variant-numeric:tabular-nums}
.profiler-outputs .po-card .ci{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px;line-height:1.3;color:#5E6C7D;margin-top:1px}
.profiler-outputs .po-card.manual .ci{color:#C77D16}
.profiler-outputs .po-card .track{height:4px;border-radius:3px;background:#e2e8f0;margin-top:6px;position:relative}
.profiler-outputs .po-card .track i{position:absolute;top:-2px;width:2px;height:8px;border-radius:2px}
/* Δ chip — inline beside the value in full state, beside the value in condensed state (never absolute) */
.profiler-outputs .po-badge,.profiler-outputs .mchip{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600;border-radius:5px;line-height:1.5;white-space:nowrap;flex:0 0 auto}
.profiler-outputs .po-badge{font-size:9px;padding:1px 4px}
.profiler-outputs .mchip{font-size:8.5px;padding:0 3px;border-radius:4px}
.profiler-outputs .po-badge.up,.profiler-outputs .mchip.up{color:#1C9968;background:#E7F4EE}
.profiler-outputs .po-badge.dn,.profiler-outputs .mchip.dn{color:#CE3F37;background:#FBEBEA}
.profiler-outputs .po-badge.man,.profiler-outputs .mchip.man{color:#C77D16;background:#FBF1DF;font-weight:500}
/* ---- condensed state: wrapping bubble grid, no horizontal scroll ---- */
.profiler-outputs .po-cond{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:7px;overflow-x:hidden}
.profiler-outputs .po-chip{display:flex;align-items:center;gap:5px;font-size:9.5px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;color:#5E6C7D}
.profiler-outputs .po-chip .dot{width:8px;height:8px;border-radius:50%}
.profiler-outputs .po-mini{display:flex;flex-direction:column;justify-content:center;gap:2px;border:1px solid #e2e8f0;border-top-width:2px;border-radius:9px;padding:9px 10px;background:#fff;min-width:0}
.profiler-outputs .po-mini.material{border-top-color:${MAT_BLUE}}
.profiler-outputs .po-mini.battery{border-top-color:${BAT_PURPLE}}
.profiler-outputs .po-mini.manual{border-color:#C77D16;background:#FDF6EB}
.profiler-outputs .po-mini.clk{cursor:pointer}
.profiler-outputs .po-mini.clk:hover{border-color:${BAT_PURPLE}}
.profiler-outputs .po-mini .mnm{font-size:10px;font-weight:500;color:#5E6C7D;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.profiler-outputs .po-mini .mrow{display:flex;align-items:baseline;gap:5px;margin-top:1px}
.profiler-outputs .po-mini .mvl{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:15px;font-weight:600;font-variant-numeric:tabular-nums;line-height:1.1}
@media(prefers-reduced-motion:reduce){.profiler-outputs{transition:none}}
`;
