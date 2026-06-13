import { GeometryConfig, TunnelConfig, AeroResults, DragBreakdown } from '../types';

/**
 * Atmospheric Properties (U.S. Std Atmosphere, h <= 11 km)
 */
function getAtmosphere(h: number) {
  const h_clamped = Math.max(0, Math.min(11000, h));
  const T0 = 288.15;
  const P0 = 101325;
  const R = 287.05;
  const gamma = 1.4;

  const T = T0 - 0.0065 * h_clamped;
  const P = P0 * Math.pow(T / T0, 5.2561);
  const rho = P / (R * T);
  const a = Math.sqrt(gamma * R * T);
  const mu = (1.458e-6 * Math.pow(T, 1.5)) / (T + 110.4);

  return { T, P, rho, a, mu };
}

/**
 * Calculate Reynolds Number and Skin Friction
 */
function calculateSkinFriction(Re: number, M: number): number {
  if (Re < 100) return 0.01; // Safety floor
  const Cfi = 0.455 / Math.pow(Math.log10(Re), 2.58);
  // Compressible correction
  return Cfi * Math.pow(1 + 0.15 * M * M, -0.58);
}

/**
 * Geometric Pre-calculations
 */
function getWettedAreas(geo: GeometryConfig) {
  const d = geo.bodyDiameter;
  const Ln = geo.noseLength;
  const Lb = geo.cylindricalLength;
  
  // Swet Nose (Ogive Approximation)
  const r = d / 2;
  const Swet_N = 2 * Math.PI * r * Ln * ((2/3) + (1/3) * Math.sqrt(1 + Math.pow(r / Ln, 2)));
  
  // Swet Body (Cylinder)
  const Swet_B = Math.PI * d * Lb;
  
  // Fins
  const c_avg = (geo.finRootChord + geo.finTipChord) / 2;
  const b = geo.finSemiSpan;
  const S_side = c_avg * b;
  const Swet_F = 2 * geo.finCount * S_side;
  
  return { Swet_N, Swet_B, Swet_F, S_side, c_avg };
}

export const solveAerodynamics = (geo: GeometryConfig, tunnel: TunnelConfig): AeroResults => {
  const { T, P, rho, a, mu } = getAtmosphere(tunnel.altitude || 0);
  
  // Speed determination
  let v = tunnel.velocity;
  let M = tunnel.mach;
  if (M > 0) {
    v = M * a;
  } else {
    M = v / a;
  }
  
  const alpha_rad = (tunnel.aoa * Math.PI) / 180;
  const D = Math.max(0.01, geo.bodyDiameter);
  const S_ref = geo.referenceArea || (Math.PI * D * D) / 4;
  const q = 0.5 * rho * v * v;
  const f = geo.finenessRatio || (geo.bodyLength / D);

  // 1. Reynolds Numbers
  const Re_N = (rho * v * geo.noseLength) / mu;
  const Re_B = (rho * v * geo.bodyLength) / mu;
  const mean_chord = (geo.finRootChord + geo.finTipChord) / 2;
  const Re_F = (rho * v * mean_chord) / mu;

  // 2. Skin Friction
  const CfN = calculateSkinFriction(Math.max(1e4, Re_N), M);
  const CfB = calculateSkinFriction(Math.max(1e4, Re_B), M);
  const CfF = calculateSkinFriction(Math.max(1e4, Re_F), M);

  const { Swet_N, Swet_B, Swet_F, S_side, c_avg } = getWettedAreas(geo);

  // 3. Base Drag (Power-OFF/ON)
  const Sb = S_ref - (geo.nozzleExitArea || 0);
  let CD_base = 0;
  const gamma = 1.4;
  
  // Subsonic Base Drag Estimate
  let Cab_prime = 0;
  if (M > 0.01) {
    if (M < 1.0) {
      Cab_prime = 0.12 + 0.13 * M * M;
    } else {
      // Supersonic Base Pressure formula approx
      Cab_prime = Math.abs(-2 / (gamma * M * M) * (Math.pow((gamma + 1) / 2, 1.1) * (1 / M) * ((2 * gamma * M * M - (gamma - 1)) / (gamma + 1)) - 1));
      Cab_prime = Math.max(0.05, Math.min(0.3, Cab_prime));
    }
  }

  if (tunnel.powerOn) {
    // Power-ON reduction (Simplified Brazzel-Henderson)
    CD_base = Cab_prime * (Sb / S_ref) * 0.4; 
  } else {
    CD_base = Cab_prime * (Sb / S_ref);
  }

  // 4. Regime Specific Drag (CD0)
  let CD_nose = 0;
  let CD_body = 0;
  let CD_fins = 0;
  let CD_wave_nose = 0;
  let CD_wave_fin = 0;

  const tc = geo.finMaxThickness / c_avg || 0.04;

  if (M < 0.8) {
    // SUBSONIC
    CD_nose = 1.02 * CfN * (Swet_N / S_ref);
    CD_body = 1.02 * CfB * (1 + 1.5 / Math.pow(f, 1.5) + 7 / Math.pow(f, 3)) * (Swet_B / S_ref);
    CD_fins = CfF * (1 + 2 * tc + 100 * Math.pow(tc, 4)) * (Swet_F / S_ref);
  } 
  else if (M >= 0.8 && M <= 1.2) {
    // TRANSONIC
    CD_nose = 1.02 * CfN * (Swet_N / S_ref);
    CD_body = 1.02 * CfB * (1 + 1.5 / Math.pow(f, 1.5) + 7 / Math.pow(f, 3)) * (Swet_B / S_ref);
    
    // Wave Drag Peak (Fig 9.6 approx)
    const wave_peak = 0.02 * Math.pow(M - 0.7, 2) / 0.09;
    CD_wave_nose = wave_peak * ( (Math.PI * D * D / 4) / S_ref );
    
    CD_fins = CfF * (1 + 1.42 * tc + 100 * Math.pow(tc, 4)) * (Swet_F / S_ref);
    // Extra transonic wave for fins
    CD_wave_fin = 0.015 * Math.pow(M - 0.8, 1.5);
  } 
  else {
    // SUPERSONIC
    CD_nose = 1.02 * CfN * (Swet_N / S_ref);
    CD_body = 1.02 * CfB * (Swet_B / S_ref);
    CD_fins = 1.05 * CfF * (Swet_F / S_ref);

    // Nose Wave Drag (Ray 1980 / Ogive)
    const ln_d = geo.noseLength / D;
    const sigma = Math.atan(D / (2 * geo.noseLength)) * (180 / Math.PI);
    const P_factor = (0.083 + 0.097 / (M * M)) * Math.pow(sigma / 10, 1.69);
    CD_wave_nose = P_factor * (1 - (2 * (196 * ln_d * ln_d - 16)) / (28 * (M + 18) * ln_d * ln_d));

    // Fin Wave Drag
    const beta = Math.sqrt(M * M - 1);
    const sweep_rad = (geo.finSweepAngle || 0) * (Math.PI / 180);
    const xt_c = geo.finMaxThicknessLoc / c_avg || 0.4;
    const B_factor = (1 / xt_c) / (1 - xt_c);
    
    // Check if LE is supersonic or subsonic
    const mu_angle = Math.asin(1 / M);
    if (Math.tan(sweep_rad) < Math.tan(mu_angle)) {
      CD_wave_fin = (B_factor / beta) * Math.pow(tc, 2) * (S_side * geo.finCount / S_ref);
    } else {
      CD_wave_fin = (B_factor / beta) * Math.pow(tc, 2) * (S_side * geo.finCount / S_ref) * Math.pow(Math.cos(sweep_rad), 2);
    }
  }

  // 5. Total Zero-Lift Drag (Ray's constant factor 1.25 for interference/protuberance)
  const CD0 = 1.25 * (CD_nose + CD_body + CD_fins + CD_base + CD_wave_nose + CD_wave_fin);

  // 6. Lift Curve Slope (CNalpha)
  const CNalpha_N = 2.0; // Per rad
  const beta_pr = M < 1.0 ? Math.sqrt(1 - M * M) : Math.sqrt(M * M - 1);
  const AR_fin = (2 * Math.pow(geo.finSemiSpan, 2)) / S_side;
  
  let CNalpha_F_single = 0;
  const sweep_rad = (geo.finSweepAngle || 0) * (Math.PI / 180);
  
  if (M < 1.0) {
    const kappa = (2 * Math.PI * AR_fin) / (2 + Math.sqrt(4 + Math.pow(AR_fin * beta_pr / Math.cos(sweep_rad), 2)));
    CNalpha_F_single = kappa;
  } else {
    // Supersonic CNalpha
    const mu_angle = Math.asin(1 / M);
    if (Math.tan(sweep_rad) < Math.tan(mu_angle)) {
      CNalpha_F_single = 4 / beta_pr;
    } else {
      // Subsonic LE in supersonic flow
      const tan_mu = Math.tan(mu_angle);
      const tan_sweep = Math.tan(sweep_rad);
      const E = Math.sqrt(1 - Math.pow(tan_sweep / tan_mu, 2));
      CNalpha_F_single = (2 * Math.PI * tan_sweep) / (beta_pr * E * tan_mu);
    }
  }

  // Interference (NACA 1307 / Pitts-Nielsen-Kaattari Slender Body Theory)
  const r_body = D / 2;
  const s_total = r_body + geo.finSemiSpan;
  const lambda = r_body / s_total;
  
  // K_WB: Wing in presence of body lift ratio
  // K_BW: Body in presence of wing lift ratio
  // Based on analytical Slender Body Theory for r/s ratio
  const K_WB = (2 / Math.PI) * (
    (Math.pow(1 + lambda, 4) * Math.atan((1 - lambda) / (1 + lambda)) - 
     lambda * Math.pow(1 - lambda, 2)) / Math.pow(Math.max(0.001, 1 - lambda), 2)
  );
  
  const K_BW = Math.pow(1 + lambda, 2) - K_WB;
  
  // Total interference factor
  let Kc = K_WB + K_BW;

  // Supersonic Interference Washout (Correction for Mach influence zone)
  if (M > 1.0) {
    const beta = Math.sqrt(M * M - 1);
    const AR_exposed = (2 * Math.pow(geo.finSemiSpan, 2)) / S_side;
    const xi = (beta * AR_exposed) / 4; 
    const washout = Math.exp(-0.25 * xi); 
    Kc = 1.0 + (Kc - 1.0) * washout;
  }

  const CNalpha_missile = CNalpha_N + CNalpha_F_single * ( (S_side * geo.finCount) / S_ref ) * Kc;
  
  const CN = CNalpha_missile * alpha_rad;
  const CL = CN * Math.cos(alpha_rad) - CD0 * Math.sin(alpha_rad);

  // 7. Induced Drag
  const CDi = CN * Math.sin(alpha_rad); 
  const CD = CD0 + CDi;

  // 8. Stability (Xcp)
  const CP_nose = 0.466 * geo.noseLength;
  const l_mac = (2/3) * (geo.finRootChord + geo.finTipChord - (geo.finRootChord * geo.finTipChord / (geo.finRootChord + geo.finTipChord)));
  const x_mac = (geo.finSemiSpan / 3) * (geo.finRootChord + 2 * geo.finTipChord) / (geo.finRootChord + geo.finTipChord) * Math.tan(sweep_rad);
  const CP_fins = (geo.bodyLength - geo.finRootChord) + x_mac + (0.25 * l_mac);

  const CP = Math.abs(CN) > 0.001 ? (CNalpha_N * alpha_rad * CP_nose + (CN - CNalpha_N * alpha_rad) * CP_fins) / CN : geo.bodyLength * 0.6;
  
  const totalMass = Math.max(0.1, geo.payloadMass + geo.dryMass + geo.propellantMass);
  const CG = (geo.payloadMass * (geo.noseLength * 0.5) + geo.dryMass * (geo.bodyLength * 0.45) + geo.propellantMass * (geo.bodyLength * 0.7)) / totalMass;
  const staticMargin = (CP - CG) / D;

  return {
    forces: { lift: CL * q * S_ref, drag: CD * q * S_ref, side: 0 },
    dragBreakdown: { 
      nose: CD_nose + CD_wave_nose,
      body: CD_body,
      fins: CD_fins + CD_wave_fin,
      base: CD_base, 
      induced: CDi,
      wave: CD_wave_nose + CD_wave_fin
    },
    coefficients: { cl: CL, cd: CD, cy: 0, cm: CN * (CG - CP) / geo.bodyLength, cn: CN },
    stability: {
      isStable: staticMargin > 0.5,
      centerOfPressure: CP,
      centerOfGravity: CG,
      staticMargin,
      ldRatio: CD !== 0 ? Math.abs(CL / CD) : 0,
      totalMass
    },
    dynamicPressure: q,
    reynoldsNumber: Re_B,
    atmosphere: {
      temperature: T,
      pressure: P,
      soundSpeed: a,
      rho
    }
  };
};
