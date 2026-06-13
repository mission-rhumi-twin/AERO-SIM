
import { GeometryConfig, TunnelConfig } from './types';

export const COLORS = {
  deepSpace: '#0A1929',
  rocketOrange: '#FF6B35',
  neonCyan: '#00E5FF',
  missionGreen: '#4CAF50',
  alertAmber: '#FFA726',
  darkBg: '#121212',
  surface: '#1E293B',
  grid: '#1e293b'
};

export const INITIAL_GEOMETRY: GeometryConfig = {
  // Body
  bodyDiameter: 0.12,
  bodyLength: 1.45,
  cylindricalLength: 1.15,
  noseLength: 0.3,
  noseType: 'Ogive',
  referenceArea: 0.0113,
  nozzleExitArea: 0.0078,

  // Fins
  finCount: 4,
  finRootChord: 0.18,
  finTipChord: 0.08,
  finSemiSpan: 0.15,
  finMaxThickness: 0.005,
  finMaxThicknessLoc: 0.06,
  finSweepAngle: 45.0,

  // Ratios
  finenessRatio: 12.083,
  noseFinenessRatio: 2.50,
  thicknessToChordRatio: 0.038,

  // Mass
  payloadMass: 15,
  propellantMass: 25,
  dryMass: 10,

  sourceType: 'default',
  surfaceRoughness: 1.0
};

export const INITIAL_TUNNEL: TunnelConfig = {
  velocity: 240,
  mach: 0,
  altitude: 0,
  density: 1.225,
  viscosity: 1.8e-5,
  aoa: 5,
  sideslip: 0,
  powerOn: false
};
