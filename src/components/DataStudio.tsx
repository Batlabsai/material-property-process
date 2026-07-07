import React, { useCallback, useEffect, useRef, useState } from "react";
import { Upload, Download, FileSpreadsheet, RefreshCw, CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";
import { buildWindowB, type DatasetInput } from "../lib/fitModels";
import { parseWorkbook, datasetToBlob, downloadBlob } from "../lib/parseWorkbook";

interface DataStudioProps {
  dataset: DatasetInput | null;   // active dataset (shared with the Plant Canvas via App)
  example: DatasetInput | null;   // pristine built-in example (for template + reset)
  onDataset: (d: DatasetInput) => void;
}
interface FitInfo { lots: number; params: number; responses: number; r2lo: number; r2hi: number; source: string; warnings: string[]; }

export default function DataStudio({ dataset, example, onDataset }: DataStudioProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const currentB = useRef<any>(null);

  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("Loading dataset…");
  const [fit, setFit] = useState<FitInfo | null>(null);
  const [showWarnings, setShowWarnings] = useState(false);
  const [dragging, setDragging] = useState(false);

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

  // profiler handshake: (re)send data whenever the iframe reports ready
  useEffect(() => {
    const onMsg = (e: MessageEvent) => { if (e.data?.type === "profiler-ready") sendToProfiler(); };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [sendToProfiler]);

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

  const StatusIcon = status === "loading" ? Loader2 : status === "error" ? AlertTriangle : CheckCircle2;
  const statusColor = status === "loading" ? "text-blue-600" : status === "error" ? "text-amber-600" : "text-emerald-600";
  const isUpload = fit && fit.source !== "example" && fit.source !== "dataset";

  return (
    <div className="w-full h-full min-h-0 flex flex-col">
      {/* controls */}
      <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50/60 shrink-0">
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

      {/* the profiler — fills the remaining height; the iframe is the ONLY scroll container */}
      <div className="bg-white flex-1 min-h-0 flex">
        <iframe
          ref={iframeRef}
          src="/profiler_app.html"
          onLoad={sendToProfiler}
          className="w-full h-full border-none block"
          title="Prediction Profiler"
        />
      </div>
    </div>
  );
}
