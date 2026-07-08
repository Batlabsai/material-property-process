import React, { useState, useRef, useEffect } from "react";
import { 
  Send, Sparkles, MessageSquare, RefreshCw, X, 
  HelpCircle, Trash2, ArrowUpRight, Cpu
} from "lucide-react";
import { ChatMessage } from "../types";

interface AIQueryPanelProps {
  initialNodeContext?: { nodeName: string; context: string } | null;
  onClearContext?: () => void;
}

export default function AIQueryPanel({ 
  initialNodeContext,
  onClearContext 
}: AIQueryPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      message: "Welcome to BatLabs Process & Material Intelligence. I am your AI engineering assistant, connected directly to Materials Inc.'s plant instrumentation and laboratory database. Ask me about process optimizations, troubleshooting sizing anomalies, d002 spacing crystal metrics, or forecasting active material cycle-life decay.",
      timestamp: new Date()
    }
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Preseed prompt if user triggers troubleshooting or question from process nodes or spec sheets
  useEffect(() => {
    if (initialNodeContext) {
      const { nodeName, context } = initialNodeContext;
      const autoPrompt = `Let's perform a technical inspection of "${nodeName}". Context: ${context}. What process variables, classifier speeds, thermal soak times, or microstructural limits should I inspect to avoid cycle-life degradation in our finished synthetic graphite active material?`;
      
      setInput(autoPrompt);
    }
  }, [initialNodeContext]);

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() || isLoading) return;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      role: "user",
      message: input,
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMsg]);
    setInput("");
    setIsLoading(true);
    
    // Clear context if pre-seeded
    if (onClearContext) {
      onClearContext();
    }

    try {
      // Package clean conversational history for the server
      const chatHistory = messages
        .filter(m => m.id !== "welcome")
        .map(m => ({
          role: m.role,
          message: m.message
        }));

      const response = await fetch("/api/gemini/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userMsg.message,
          history: chatHistory,
          context: initialNodeContext ? `${initialNodeContext.nodeName}: ${initialNodeContext.context}` : undefined
        })
      });

      const data = await response.json();
      if (data.error) throw new Error(data.error);

      setMessages(prev => [...prev, {
        id: `msg-${Date.now() + 1}`,
        role: "assistant",
        message: data.text,
        timestamp: new Date()
      }]);

    } catch (err: any) {
      console.error(err);
      setMessages(prev => [...prev, {
        id: `msg-err-${Date.now()}`,
        role: "assistant",
        message: `System alert: Unable to resolve process query. Check your network or verify your Gemini credentials in Secrets. Detailed exception: ${err.message || "Endpoint error"}`,
        timestamp: new Date()
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleClearChat = () => {
    if (confirm("Reset conversation logs? This clears previous process parameters context.")) {
      setMessages([
        {
          id: "welcome",
          role: "assistant",
          message: "Conversation reset. I am ready to analyze another series of process steps or material specifications.",
          timestamp: new Date()
        }
      ]);
      if (onClearContext) onClearContext();
    }
  };

  const sampleQuestions = [
    {
      q: "Troubleshoot classifier speeds vs shaping fines",
      full: "We are observing an elevated percentage of fines (<5µm) after the shaping stage. How should we adjust the spheroidization mill rotor speeds and the classifier RPM to maximize active yield while preserving the 1.05 g/cm³ tap density?"
    },
    {
      q: "Why Mg doping trades capacity for cycle life",
      full: "Why does Mg doping trade reversible capacity for cycle life in LMFP, and where is the optimum? Walk me through the mechanism — Mn-site / lattice stabilization that suppresses Mn dissolution versus the direct capacity penalty (~1.5–1.7 mAh/g per mol%) — and how to locate the interior sweet spot between the cycle-life floor and the capacity floor."
    },
    {
      q: "Sulfur contamination in coke feedstock",
      full: "Our incoming needle coke COA indicates a sulfur content of S = 0.65% which exceeds our 0.5% threshold. What thermal profile adjustments during calcination and graphitization are needed to prevent rapid degassing/puffing voids?"
    }
  ];

  return (
    <div className="flex flex-col bg-white border border-slate-200 rounded-xl h-[560px] overflow-hidden shadow-sm">
      {/* Header */}
      <div className="flex items-center justify-between p-4 bg-slate-50 border-b border-slate-200">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center">
            <Cpu className="w-4.5 h-4.5 text-blue-600" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              AI Engineering Chat
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            </h3>
            <p className="text-[11px] text-slate-500 font-medium">Connected to process model gemini-3.5-flash</p>
          </div>
        </div>
        
        <button
          onClick={handleClearChat}
          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer transition-colors border border-transparent hover:border-slate-200"
          title="Clear Conversation"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Active Context Bar */}
      {initialNodeContext && (
        <div className="flex items-center justify-between px-4 py-2 bg-blue-50 border-b border-blue-100 text-[11px] text-slate-700">
          <span className="flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-amber-500 animate-pulse" />
            <span>Active inspection target: <strong className="font-bold text-emerald-700">{initialNodeContext.nodeName}</strong></span>
          </span>
          <button 
            onClick={onClearContext}
            className="text-slate-400 hover:text-slate-700 cursor-pointer p-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Message Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin scrollbar-thumb-slate-200">
        {messages.map((m) => (
          <div 
            key={m.id}
            className={`flex ${m.role === "user" ? "justify-end" : "justify-start"} animate-fade-in`}
          >
            <div 
              className={`max-w-[85%] rounded-xl p-3 text-xs leading-relaxed shadow-sm ${
                m.role === "user"
                  ? "bg-slate-900 text-white rounded-br-none"
                  : "bg-slate-50 text-slate-800 border border-slate-200 rounded-bl-none"
              }`}
            >
              {/* Message Role Indicator */}
              <div className={`text-[9px] font-bold uppercase tracking-widest mb-1 ${
                m.role === "user" ? "text-slate-300 text-right" : "text-blue-600"
              }`}>
                {m.role === "user" ? "Anode Process Engineer" : "AI Engineering Agent"}
              </div>
              
              {/* Message Content */}
              <div className="whitespace-pre-wrap font-sans select-text leading-relaxed font-medium">
                {m.message}
              </div>

              {/* Timestamp */}
              <div className="text-[8px] opacity-55 mt-1.5 text-right font-mono font-medium">
                {m.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="flex justify-start animate-pulse">
            <div className="bg-slate-50 border border-slate-200 rounded-xl rounded-bl-none p-3.5 max-w-[80%] flex items-center gap-2 text-xs text-slate-500 shadow-sm font-medium">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600" />
              <span>Analyzing process kinetics and thermal equations...</span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Quick suggestions if chat is fresh or context is clean */}
      {messages.length < 3 && !isLoading && (
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50">
          <div className="text-[9px] text-slate-400 uppercase font-bold tracking-wider mb-2 flex items-center gap-1 select-none">
            <HelpCircle className="w-3.5 h-3.5 text-slate-400" /> Quick Analysis Presets
          </div>
          <div className="flex flex-wrap gap-2">
            {sampleQuestions.map((sq, idx) => (
              <button
                key={idx}
                onClick={() => setInput(sq.full)}
                className="text-[10px] text-left py-1.5 px-2.5 bg-white hover:bg-slate-100 text-slate-700 rounded-lg border border-slate-200 hover:border-blue-500 cursor-pointer transition-all flex items-center gap-1.5 text-ellipsis overflow-hidden whitespace-nowrap max-w-full font-bold shadow-sm"
              >
                <span>{sq.q}</span>
                <ArrowUpRight className="w-3 h-3 text-blue-500 flex-shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Input Box */}
      <form onSubmit={handleSend} className="p-3.5 bg-slate-50 border-t border-slate-200 flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a technical question..."
          className="flex-1 text-xs bg-white border border-slate-200 focus:border-slate-400 focus:ring-1 focus:ring-slate-400 rounded-lg px-3 py-2.5 text-slate-800 outline-none placeholder-slate-400 shadow-sm font-medium"
          disabled={isLoading}
        />
        <button
          type="submit"
          disabled={!input.trim() || isLoading}
          className="p-2.5 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 rounded-lg text-white cursor-pointer transition-colors flex items-center justify-center flex-shrink-0 shadow-sm"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
