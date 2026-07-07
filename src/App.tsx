import React, { useState, useEffect } from "react";
import { 
  Layers, Table, Cpu, ShieldAlert, BookOpen, 
  Settings, HelpCircle, Flame, Sparkles, TrendingUp, MessageSquare, X
} from "lucide-react";
import PlantCanvas from "./components/PlantCanvas";
import MaterialSpecs from "./components/MaterialSpecs";
import AIQueryPanel from "./components/AIQueryPanel";
import DataStudio from "./components/DataStudio";
import type { DatasetInput } from "./lib/fitModels";

export default function App() {
  const [activeTab, setActiveTab] = useState<"process" | "specs" | "profiler">("profiler");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");

  // The active dataset drives BOTH the Plant Canvas and the Battery-Performance model,
  // so the two tabs always show the identical process. Uploads flow up via onDataset.
  const [dataset, setDataset] = useState<DatasetInput | null>(null);
  const [example, setExample] = useState<DatasetInput | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/cathode_example.json").then((r) => r.json()).then((d: DatasetInput) => {
      if (!alive) return; setExample(d); setDataset(d);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const [aiContext, setAiContext] = useState<{ nodeName: string; context: string } | null>(null);
  const [isChatOpen, setIsChatOpen] = useState(false);

  const handleAskAIAboutNode = (nodeName: string, context: string) => {
    setAiContext({ nodeName, context });
    setIsChatOpen(true);
  };

  const handleAskAIAboutSpec = (specName: string, specDetails: string) => {
    setAiContext({ 
      nodeName: specName, 
      context: `Material Active Grade Specification Sheet. Sizing, surface area, graphitization crystallization d002 spacing and performance criteria: ${specDetails}` 
    });
    setIsChatOpen(true);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans flex flex-col antialiased pb-24 relative overflow-hidden">
      <header className="sticky top-0 z-50 bg-white border-b border-slate-200 shadow-sm px-6 py-3.5">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-slate-900 rounded flex items-center justify-center shadow-md">
              <Flame className="w-5.5 h-5.5 text-slate-100" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg font-bold text-slate-950 uppercase tracking-tight">Materials Inc.</h1>
                <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full uppercase border border-blue-100">Specification V4.2</span>
              </div>
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Cathode &amp; Materials Process Intelligence Platform</p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-700 rounded-full border border-emerald-100 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
              <span>LIMS Connected</span>
            </span>
            <span className="text-slate-300">|</span>
            <span className="font-semibold text-slate-600 uppercase tracking-wider text-[11px]">Mandya active line</span>
          </div>
        </div>
      </header>

      <div className="border-b border-slate-200 bg-white shadow-sm z-40 relative">
        <div className="max-w-7xl mx-auto px-6 flex justify-between items-center">
          <div className="flex space-x-2 py-2.5">
            <button
              onClick={() => setActiveTab("process")}
              className={`flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider px-4 py-2 rounded-lg cursor-pointer transition-all ${
                activeTab === "process" ? "bg-slate-900 text-white shadow-sm" : "text-slate-500 hover:text-slate-900 hover:bg-slate-50"
              }`}
            >
              <Layers className="w-4 h-4" /> Plant Canvas Map
            </button>
            <button
              onClick={() => setActiveTab("specs")}
              className={`flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider px-4 py-2 rounded-lg cursor-pointer transition-all ${
                activeTab === "specs" ? "bg-slate-900 text-white shadow-sm" : "text-slate-500 hover:text-slate-900 hover:bg-slate-50"
              }`}
            >
              <Table className="w-4 h-4" /> Material Specifications
            </button>
            <button
              onClick={() => setActiveTab("profiler")}
              className={`flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider px-4 py-2 rounded-lg cursor-pointer transition-all ${
                activeTab === "profiler" ? "bg-slate-900 text-white shadow-sm" : "text-slate-500 hover:text-slate-900 hover:bg-slate-50"
              }`}
            >
              <TrendingUp className="w-4 h-4" /> Battery Performance
            </button>
          </div>
          <div className="hidden md:flex items-center gap-1 text-[11px] text-slate-500 font-medium">
            <BookOpen className="w-3.5 h-3.5 text-slate-400" />
            <span>SOP standard verification active</span>
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 flex flex-col justify-start">
        {activeTab === "process" && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
              <span className="text-[10px] font-bold text-blue-600 uppercase tracking-widest">Manufacturing & Metrology</span>
              <h2 className="text-xl font-bold text-slate-900 mt-1 mb-2">Interactive Plant Process & Metrology Canvas</h2>
              <p className="text-xs text-slate-500 leading-relaxed">The same process shown in the Battery Performance model — an editable LFP / LMFP thermo-fusion line (feedstock → blend &amp; mill → thermo-fusion → classification → finish) with its in-line metrology. Click any step or QC check to edit equipment, data sources, and SOP notes.</p>
            </div>
            <PlantCanvas selectedNodeId={selectedNodeId} onSelectNode={setSelectedNodeId} onAskAIAboutNode={handleAskAIAboutNode} dataset={dataset} />
          </div>
        )}
        {activeTab === "specs" && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
              <span className="text-[10px] font-bold text-blue-600 uppercase tracking-widest">Active Grade Intelligence</span>
              <h2 className="text-xl font-bold text-slate-900 mt-1 mb-2">Active Anode Material Specifications Sheet & Decay Analytics</h2>
              <p className="text-xs text-slate-500 leading-relaxed">Comprehensive data specifications for physical, chemical, and electrochemical parameters...</p>
            </div>
            <MaterialSpecs onAskAIAboutSpec={handleAskAIAboutSpec} />
          </div>
        )}
        {activeTab === "profiler" && (
          <div className="space-y-6 w-full">
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
              <span className="text-[10px] font-bold text-blue-600 uppercase tracking-widest">Statistical Material Modeling</span>
              <h2 className="text-xl font-bold text-slate-900 mt-1 mb-2">Predictive Modeling & Process-to-Material Correlations</h2>
              <p className="text-xs text-slate-500 leading-relaxed">Upload your own multi-stage process data (or start from the template) and the app builds the entire predictive cascade in your browser — regression models, confidence &amp; prediction intervals, pilot-lot dots, control limits, and a solver to reverse-engineer setpoints for any target. No coding, no server round-trip.</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden min-h-[800px]">
              <DataStudio dataset={dataset} example={example} onDataset={setDataset} />
            </div>
          </div>
        )}
      </main>

      <div className="fixed bottom-0 right-4 md:right-8 z-50 flex flex-col items-end pointer-events-none">
        <div className={`transition-all duration-300 ease-in-out transform origin-bottom-right pointer-events-auto bg-white border border-slate-200 shadow-2xl rounded-t-xl overflow-hidden flex flex-col w-[380px] sm:w-[450px] ${isChatOpen ? 'h-[550px] opacity-100 translate-y-0' : 'h-0 opacity-0 translate-y-10'}`}>
          <div className="bg-slate-900 text-white px-4 py-3 flex justify-between items-center cursor-pointer hover:bg-slate-800 transition-colors" onClick={() => setIsChatOpen(false)}>
            <div className="flex items-center gap-2 font-bold text-sm tracking-wide">
              <Sparkles className="w-4 h-4 text-blue-400" /> AI Assistant
              {aiContext && <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse ml-2" />}
            </div>
            <X className="w-4 h-4 text-slate-400 hover:text-white" />
          </div>
          <div className="flex-1 overflow-hidden relative bg-slate-50 flex flex-col">
            {isChatOpen && <AIQueryPanel initialNodeContext={aiContext} onClearContext={() => setAiContext(null)} />}
          </div>
        </div>
        {!isChatOpen && (
          <button onClick={() => setIsChatOpen(true)} className="pointer-events-auto mb-6 bg-slate-900 hover:bg-slate-800 text-white px-5 py-3.5 rounded-full shadow-xl flex items-center gap-2 font-bold text-sm transition-transform hover:scale-105 border border-slate-700 hover:border-blue-500 group">
            <MessageSquare className="w-5 h-5 text-blue-400 group-hover:text-blue-300" />
            <span className="tracking-wide">Ask AI</span>
            {aiContext && (
              <span className="absolute -top-1 -right-1 flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-500"></span>
              </span>
            )}
          </button>
        )}
      </div>

      <footer className="mt-auto border-t border-slate-200 bg-slate-100 p-4 text-center text-xs text-slate-500 z-30 relative">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-2">
          <span>&copy; 2026 MATERIALS INC. | RESEARCH & DEVELOPMENT FACILITY.</span>
          <div className="flex gap-4">
            <span className="text-emerald-700 font-semibold flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-600" /> Thermo-Fusion Line Connected</span>
            <span className="text-slate-400 font-mono">REF_CODE: GI_S_MOD_09232</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
