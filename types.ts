
import * as THREE from 'three';

export type NoseType = 'Ogive' | 'Conical' | 'Hemispherical';
export type ControlType = 'Fins' | 'TVC' | 'Hybrid';
export type FinType = 'Rectangular' | 'Trapezoidal' | 'Delta';

export interface DragBreakdown {
  nose: number;      // Nose drag (friction + form)
  body: number;      // Body cylinder drag (friction)
  fins: number;      // Fin drag (friction + interference)
  base: number;      // Rear vacuum drag
  induced: number;   // Lift-related (alpha dependent)
  wave: number;      // Transonic/Supersonic
  parasitic?: number; // Keep for backward compatibility if needed, but we'll use totals
}

export interface CustomAeroData {
  cd0: number;
  cl_alpha: number;
  estimatedArea: number;
  aiExplanation: string;
  breakdown: DragBreakdown;
}

export interface GeometryConfig {
  // Body Geometry
  bodyDiameter: number; // m (d)
  bodyLength: number; // m (L_total)
  cylindricalLength: number; // m (L_body)
  noseLength: number; // m (L_n)
  noseType: NoseType;
  referenceArea: number; // m2 (S_ref)
  nozzleExitArea: number; // m2 (A_exit)

  // Fin Geometry
  finCount: number; // (n_fins)
  finRootChord: number; // m (c_r)
  finTipChord: number; // m (c_t)
  finSemiSpan: number; // m (b)
  finMaxThickness: number; // m (t_max)
  finMaxThicknessLoc: number; // m (x_t)
  finSweepAngle: number; // deg (Lambda_LE)

  // Calculated Ratios (Metadata)
  finenessRatio: number; // L_total / d
  noseFinenessRatio: number; // Ln / d
  thicknessToChordRatio: number; // t_max / c_avg

  // Mass Properties
  payloadMass: number; // kg
  propellantMass: number; // kg
  dryMass: number; // kg

  // CAD Import
  customMesh?: THREE.BufferGeometry;
  customAero?: CustomAeroData;
  originalScale?: number; 
  detectedDimensions?: { x: number, y: number, z: number };
  
  // Input Origin Tracking
  sourceType: 'default' | 'stl' | 'inp';
  surfaceRoughness: number; // Dimensionless factor (1.0 = smooth)
}

export interface TunnelConfig {
  velocity: number; // m/s (Primary if Mach is 0)
  mach: number;     // Mach Number (Overrides velocity if > 0)
  altitude: number; // m
  density: number; // kg/m3 (Auto-calculated if altitude is used)
  viscosity: number; // Pa.s
  aoa: number; // degrees (alpha)
  sideslip: number; // degrees (beta)
  powerOn: boolean; // For base drag calculation
}

export interface AeroResults {
  forces: {
    lift: number;
    drag: number;
    side: number;
  };
  dragBreakdown: DragBreakdown;
  coefficients: {
    cl: number;
    cd: number;
    cy: number;
    cm: number;
    cn: number;
  };
  stability: {
    isStable: boolean;
    centerOfPressure: number; 
    centerOfGravity: number; 
    staticMargin: number;
    ldRatio: number;
    totalMass: number;
  };
  dynamicPressure: number; // N/m2 (q)
  reynoldsNumber: number;  // Dimensionless (Re)
  atmosphere: {
    temperature: number; // K
    pressure: number;    // Pa
    soundSpeed: number;  // m/s
    rho: number;         // kg/m3
  };
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface TrajectoryPoint {
  range: number;
  altitude: number;
}
