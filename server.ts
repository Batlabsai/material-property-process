import express from "express";
import path from "path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const app = express();
// Hosts (Cloud Run, Render, Fly, Railway, …) inject the port to bind. Fall back to 3000 locally.
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());

// Initialize Gemini SDK lazily to avoid crashing on start if the key is missing
let aiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not defined in the environment secrets.");
    }
    aiClient = new GoogleGenAI({
      apiKey: apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return aiClient;
}

// API endpoint for Chat and Material Optimizer
app.post("/api/gemini/chat", async (req, res) => {
  try {
    const { message, history, context } = req.body;
    if (!message) {
      res.status(400).json({ error: "Message is required" });
      return;
    }

    const ai = getAiClient();
    
    // Setup system instructions based on the application's domain context
    const systemInstruction = `You are BatLabs AI, a world-class battery material scientist and process intelligence engineer specializing in synthetic and spherical natural graphite anode manufacturing for lithium-ion batteries.
You are assisting an engineer at a state-of-the-art facility for Materials Inc.

Context about the plant process:
- Process stages:
  1. Raw Feedstock: Coke intake (COA per lot, sulfur spec S < 0.5%).
  2. Crushing: Jaw + roll crusher (SOP-crush-01).
  3. Impact milling: ACM impact mill (Classifier speed controls fines).
  4. Shaping: Spheroidization mill (Target D50 10-20µm, managing yield vs fines).
  5. Calcination: Rotary calciner (temp-profile SOP).
  6. Graphitization: Acheson or LWG (Longitudinal Graphitization) furnace (targeting d002 spacing < 0.3360 nm, higher peak temp improves graphitization).
  7. Final Product: Blend and pack.
- Metrology checkpoints (LIMS):
  - PSD check (m1, LIMS.PSD_CRUSH): PSD D50, PSD D10 / D90.
  - Mill PSD (m2, LIMS.PSD_MILL): PSD D50, PSD D90.
  - Shaping QC (m3, LIMS.SHAPE_QC): SEM morphology, PSD D50, tap density, BET Specific Surface Area (SSA).
  - Calcination QC (m4, LIMS.CALC_QC): Tap density, PSD D50, BET SSA.
  - Graphite QC (m5, LIMS.GRAPH_QC): XRD Lc/La, d002 spacing (<0.3360 nm), PSD D50, BET SSA, DTA weight loss, physisorption.

Context about the materials:
- GIPL-Syn-15 (High-Power Synthetic): D50=15.2µm, Tap Density=1.05g/cm³, BET SSA=2.2m²/g, Rev Capacity=355mAh/g, ICE=94.2%, d002=0.3356nm, Cycle Life=3,500 cycles (80% SOH at 1C).
- GIPL-Syn-18 (High-Energy Synthetic): D50=18.5µm, Tap Density=1.10g/cm³, BET SSA=1.5m²/g, Rev Capacity=362mAh/g, ICE=93.8%, d002=0.3355nm, Cycle Life=4,500 cycles (80% SOH at 0.5C).
- GIPL-Nat-16 (Spherical Natural): D50=16.0µm, Tap Density=0.98g/cm³, BET SSA=3.1m²/g, Rev Capacity=365mAh/g, ICE=92.5%, d002=0.3354nm, Cycle Life=2,500 cycles (80% SOH at 1C).
- GIPL-Composite-5S (Silicon-Graphite Composite): D50=15.5µm, Tap Density=1.12g/cm³, BET SSA=2.8m²/g, Rev Capacity=420mAh/g, ICE=90.5%, d002=0.3358nm, Cycle Life=1,500 cycles (80% SOH at 1C).

Your tone should be highly professional, scientifically rigorous, and focused on helping the engineer troubleshoot process anomalies (e.g. classifier speed, graphitization peak temperature, tap density variations, d002 spacing anomalies) and optimize cycle-life outcomes. Keep answers structured, insightful, and concise.`;

    // Format chat history for the chats.create SDK endpoint
    // The history parameter is an array of { role: "user" | "model", message: string }
    const chat = ai.chats.create({
      model: "gemini-3.5-flash",
      config: {
        systemInstruction,
        temperature: 0.7,
      },
      // Seed initial history if provided
      history: history ? history.map((h: any) => ({
        role: h.role === "assistant" ? "model" : h.role,
        parts: [{ text: h.message }]
      })) : []
    });

    const response = await chat.sendMessage({
      message: message + (context ? `\n\n[Active Engineer Context: User is currently inspecting ${context}]` : "")
    });

    res.json({ text: response.text });
  } catch (error: any) {
    console.error("Gemini Chat Error:", error);
    res.status(500).json({ error: error.message || "Failed to generate response from Gemini" });
  }
});

app.post("/api/gemini/optimize", async (req, res) => {
  try {
    const { targetSpecs, currentGrade } = req.body;
    const ai = getAiClient();

    const prompt = `Perform a process engineering optimization report for the following anode material targets:
- Current base material: ${currentGrade}
- Target changes: ${JSON.stringify(targetSpecs)}

Provide a detailed structured response in Markdown format covering:
1. Scientific feasibility of these targets (e.g., thermodynamic limits, tap density constraints, d002 spacing vs graphitization energy).
2. Recommended adjustments in the process parameters:
   - Milling/shaping classifier speeds (to control D50 & SSA).
   - Calcination temperature profiles.
   - Graphitization peak temperatures and soak times (to minimize d002 and optimize capacity/ICE).
3. Predicted impact on cycle life (how these changes will scale the cycle-life decay curves and why).
4. Direct actionable checklist for the plant floor.

Keep it strictly scientific, professional, and practical for an anode manufacturer.`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        temperature: 0.4,
      }
    });

    res.json({ report: response.text });
  } catch (error: any) {
    console.error("Gemini Optimize Error:", error);
    res.status(500).json({ error: error.message || "Failed to run optimization analysis" });
  }
});

// Serve frontend
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
