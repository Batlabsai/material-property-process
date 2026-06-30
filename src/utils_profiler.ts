import { PROFILER_DATA } from "./data_profiler";
import { BAT_MODELS, FACTORS_METADATA } from "./data_profiler_part2";

export interface PredictionResult {
  value: number;
  ci: [number, number];
  pi: [number, number];
  v: number; // multiplier x^T (X^T X)^-1 x
}

export interface FullPredictionState {
  // Layer 1
  crush_D50: PredictionResult;
  mill_D50: PredictionResult;
  mill_SSA: PredictionResult;
  sh_sph: PredictionResult;
  sh_tap: PredictionResult;
  sh_span: PredictionResult;
  carb_SSA: PredictionResult;
  gr_cryst: PredictionResult;
  gr_fe: PredictionResult;
  gr_ni: PredictionResult;

  // Layer 2
  eol_D50: PredictionResult;
  eol_span: PredictionResult;
  eol_BET: PredictionResult;
  eol_tap: PredictionResult;
  eol_cryst: PredictionResult;
  eol_sph: PredictionResult;
  eol_fe: PredictionResult;
  eol_ni: PredictionResult;

  // Layer 3
  bat_lli: PredictionResult;
  bat_lam: PredictionResult;
  bat_kin: PredictionResult;
  bat_cyclelife: PredictionResult;
}

// Predict a single model given input values in order of its factors
export function predictModel(model: any, factorValues: number[]): PredictionResult {
  const coef = model.coef;
  const XtXinv = model.XtXinv;
  const s = model.s;
  const tcrit = model.tcrit;

  // Augment input with 1 for the intercept at index 0
  const x = [1, ...factorValues];

  // Predict value
  let value = coef[0];
  for (let i = 0; i < factorValues.length; i++) {
    value += coef[i + 1] * factorValues[i];
  }

  // Calculate v = x^T * (X^T X)^-1 * x
  let v = 0;
  for (let r = 0; r < x.length; r++) {
    let temp = 0;
    for (let c = 0; c < x.length; c++) {
      temp += XtXinv[r][c] * x[c];
    }
    v += x[r] * temp;
  }
  v = Math.max(0, v); // Prevent tiny negative float rounding errors

  // Confidence and prediction intervals
  const ciHalf = tcrit * s * Math.sqrt(v);
  const piHalf = tcrit * s * Math.sqrt(1 + v);

  return {
    value,
    ci: [value - ciHalf, value + ciHalf],
    pi: [value - piHalf, value + piHalf],
    v
  };
}

// Run the cascade prediction
export function computeCascade(factors: { [key: string]: number }): FullPredictionState {
  // Layer 1
  const crush_D50 = predictModel(BAT_MODELS.crush_D50, [
    factors["cr:Crusher Gap (mm)"],
    factors["cr:Feed Rate (kg/h)"]
  ]);

  const mill_D50 = predictModel(PROFILER_DATA.models.mill_D50, [
    factors["mi:Classifier Speed (rpm)"],
    factors["mi:Rotor Tip Speed (m/s)"],
    factors["mi:Mill Feed Rate (kg/h)"],
    crush_D50.value // Dynamic dependency!
  ]);

  const mill_SSA = predictModel(PROFILER_DATA.models.mill_SSA, [
    factors["mi:Classifier Speed (rpm)"],
    factors["mi:Rotor Tip Speed (m/s)"],
    factors["mi:Mill Feed Rate (kg/h)"]
  ]);

  const sh_sph = predictModel(PROFILER_DATA.models.sh_sph, [
    factors["sh:Rotor Speed (rpm)"],
    factors["sh:Residence Time (min)"],
    factors["sh:Fines Cut Point (µm)"]
  ]);

  const sh_tap = predictModel(PROFILER_DATA.models.sh_tap, [
    factors["sh:Rotor Speed (rpm)"],
    factors["sh:Residence Time (min)"],
    factors["sh:Fines Cut Point (µm)"]
  ]);

  const sh_span = predictModel(PROFILER_DATA.models.sh_span, [
    factors["sh:Rotor Speed (rpm)"],
    factors["sh:Residence Time (min)"],
    factors["sh:Fines Cut Point (µm)"]
  ]);

  const carb_SSA = predictModel(PROFILER_DATA.models.carb_SSA, [
    factors["ca:Peak Temp (°C)"],
    factors["ca:Soak Time (h)"],
    factors["coat_fill"]
  ]);

  const gr_cryst = predictModel(PROFILER_DATA.models.gr_cryst, [
    factors["gr:Peak Temp (°C)"],
    factors["gr:Soak Time (h)"]
  ]);

  const gr_fe = predictModel(PROFILER_DATA.models.gr_fe, [
    factors["gr:Peak Temp (°C)"],
    factors["gr:Soak Time (h)"],
    factors["gr:Purge Gas Flow (Nm³/h)"]
  ]);

  const gr_ni = predictModel(PROFILER_DATA.models.gr_ni, [
    factors["gr:Peak Temp (°C)"],
    factors["gr:Soak Time (h)"],
    factors["gr:Purge Gas Flow (Nm³/h)"]
  ]);

  // Layer 2 predictions
  const eol_D50 = predictModel(PROFILER_DATA.models.eol_D50, [mill_D50.value]);
  const eol_span = predictModel(PROFILER_DATA.models.eol_span, [sh_span.value]);
  const eol_BET = predictModel(PROFILER_DATA.models.eol_BET, [carb_SSA.value]);
  const eol_tap = predictModel(PROFILER_DATA.models.eol_tap, [sh_tap.value]);
  const eol_cryst = predictModel(PROFILER_DATA.models.eol_cryst, [gr_cryst.value]);
  const eol_sph = predictModel(PROFILER_DATA.models.eol_sph, [sh_sph.value]);
  const eol_fe = predictModel(PROFILER_DATA.models.eol_fe, [gr_fe.value]);
  const eol_ni = predictModel(PROFILER_DATA.models.eol_ni, [gr_ni.value]);

  // Propagation of uncertainty using Delta-Method
  // Let's propagate standard errors to Layer 3 models
  const makeLayer3Prediction = (model: any) => {
    const rawPrediction = predictModel(model, [
      eol_D50.value,
      eol_span.value,
      eol_BET.value,
      eol_tap.value,
      eol_cryst.value,
      eol_sph.value,
      eol_fe.value,
      eol_ni.value
    ]);

    // Layer 2 variances (ci half width divided by t_crit)^2
    const var_D50 = Math.pow((eol_D50.ci[1] - eol_D50.value) / PROFILER_DATA.models.eol_D50.tcrit, 2);
    const var_span = Math.pow((eol_span.ci[1] - eol_span.value) / PROFILER_DATA.models.eol_span.tcrit, 2);
    const var_BET = Math.pow((eol_BET.ci[1] - eol_BET.value) / PROFILER_DATA.models.eol_BET.tcrit, 2);
    const var_tap = Math.pow((eol_tap.ci[1] - eol_tap.value) / PROFILER_DATA.models.eol_tap.tcrit, 2);
    const var_cryst = Math.pow((eol_cryst.ci[1] - eol_cryst.value) / PROFILER_DATA.models.eol_cryst.tcrit, 2);
    const var_sph = Math.pow((eol_sph.ci[1] - eol_sph.value) / PROFILER_DATA.models.eol_sph.tcrit, 2);
    const var_fe = Math.pow((eol_fe.ci[1] - eol_fe.value) / PROFILER_DATA.models.eol_fe.tcrit, 2);
    const var_ni = Math.pow((eol_ni.ci[1] - eol_ni.value) / PROFILER_DATA.models.eol_ni.tcrit, 2);

    const coef_D50 = model.coef[1];
    const coef_span = model.coef[2];
    const coef_BET = model.coef[3];
    const coef_tap = model.coef[4];
    const coef_cryst = model.coef[5];
    const coef_sph = model.coef[6];
    const coef_fe = model.coef[7];
    const coef_ni = model.coef[8];

    // Delta method propagated variance
    const propagatedVariance = 
      Math.pow(coef_D50, 2) * var_D50 +
      Math.pow(coef_span, 2) * var_span +
      Math.pow(coef_BET, 2) * var_BET +
      Math.pow(coef_tap, 2) * var_tap +
      Math.pow(coef_cryst, 2) * var_cryst +
      Math.pow(coef_sph, 2) * var_sph +
      Math.pow(coef_fe, 2) * var_fe +
      Math.pow(coef_ni, 2) * var_ni;

    // Total standard error combines native residual variance and propagated variance
    const nativeVariance = Math.pow(model.s, 2);
    const totalVariance = nativeVariance * rawPrediction.v + propagatedVariance;
    const totalSE = Math.sqrt(totalVariance);

    const ciHalf = model.tcrit * totalSE;
    const piHalf = model.tcrit * Math.sqrt(nativeVariance * (1 + rawPrediction.v) + propagatedVariance);

    return {
      value: rawPrediction.value,
      ci: [rawPrediction.value - ciHalf, rawPrediction.value + ciHalf] as [number, number],
      pi: [rawPrediction.value - piHalf, rawPrediction.value + piHalf] as [number, number],
      v: rawPrediction.v
    };
  };

  const bat_lli = makeLayer3Prediction(BAT_MODELS.bat_lli);
  const bat_lam = makeLayer3Prediction(BAT_MODELS.bat_lam);
  const bat_kin = makeLayer3Prediction(BAT_MODELS.bat_kin);
  const bat_cyclelife = makeLayer3Prediction(BAT_MODELS.bat_cyclelife);

  return {
    crush_D50,
    mill_D50,
    mill_SSA,
    sh_sph,
    sh_tap,
    sh_span,
    carb_SSA,
    gr_cryst,
    gr_fe,
    gr_ni,
    eol_D50,
    eol_span,
    eol_BET,
    eol_tap,
    eol_cryst,
    eol_sph,
    eol_fe,
    eol_ni,
    bat_lli,
    bat_lam,
    bat_kin,
    bat_cyclelife
  };
}

// Numerical multi-objective solver to search the parameter space for target battery properties
export function optimizeRecipe(
  targets: { lli?: number; lam?: number; kin?: number; cyclelife?: number },
  currentFactors: { [key: string]: number }
): { [key: string]: number } {
  // Simple randomized hill-climbing search that takes small localized steps
  let bestFactors = { ...currentFactors };
  
  const lossFunction = (f: { [key: string]: number }) => {
    const predictions = computeCascade(f);
    let loss = 0;
    
    if (targets.lli !== undefined) {
      loss += Math.pow(predictions.bat_lli.value - targets.lli, 2) * 5.0;
    }
    if (targets.lam !== undefined) {
      loss += Math.pow(predictions.bat_lam.value - targets.lam, 2) * 5.0;
    }
    if (targets.kin !== undefined) {
      loss += Math.pow(predictions.bat_kin.value - targets.kin, 2) * 2.0;
    }
    if (targets.cyclelife !== undefined) {
      loss += Math.pow((predictions.bat_cyclelife.value - targets.cyclelife) / 10, 2) * 0.5;
    }
    
    return loss;
  };

  let bestLoss = lossFunction(bestFactors);
  let temperature = 1.0;

  for (let iter = 0; iter < 400; iter++) {
    const candidate = { ...bestFactors };
    
    // Choose a random factor to mutate
    const keys = Object.keys(FACTORS_METADATA);
    const key = keys[Math.floor(Math.random() * keys.length)];
    const meta = FACTORS_METADATA[key];
    
    // Mutate with gaussian-like step relative to temperature and bounds
    const span = meta.max - meta.min;
    const step = (Math.random() - 0.5) * span * 0.15 * temperature;
    candidate[key] = Math.min(meta.max, Math.max(meta.min, candidate[key] + step));

    const candidateLoss = lossFunction(candidate);
    if (candidateLoss < bestLoss) {
      bestLoss = candidateLoss;
      bestFactors = candidate;
    }
    
    temperature *= 0.99;
  }

  return bestFactors;
}
