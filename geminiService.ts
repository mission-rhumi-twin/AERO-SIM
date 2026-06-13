
import { GoogleGenAI, Type } from "@google/genai";
import { GeometryConfig, TunnelConfig, CustomAeroData } from "../types";

const cadAnalysisSchema = {
  type: Type.OBJECT,
  properties: {
    cd0: { type: Type.NUMBER },
    cl_alpha: { type: Type.NUMBER },
    estimatedArea: { type: Type.NUMBER },
    aiExplanation: { type: Type.STRING },
    breakdown: {
      type: Type.OBJECT,
      properties: {
        parasitic: { type: Type.NUMBER },
        induced: { type: Type.NUMBER },
        wave: { type: Type.NUMBER },
        base: { type: Type.NUMBER }
      },
      required: ['parasitic', 'induced', 'wave', 'base']
    }
  },
  required: ['cd0', 'cl_alpha', 'estimatedArea', 'aiExplanation', 'breakdown']
};

const geometryConfigSchema = {
  type: Type.OBJECT,
  properties: {
    bodyDiameter: { type: Type.NUMBER },
    bodyLength: { type: Type.NUMBER },
    cylindricalLength: { type: Type.NUMBER },
    noseLength: { type: Type.NUMBER },
    referenceArea: { type: Type.NUMBER },
    nozzleExitArea: { type: Type.NUMBER },
    finCount: { type: Type.NUMBER },
    finRootChord: { type: Type.NUMBER },
    finTipChord: { type: Type.NUMBER },
    finSemiSpan: { type: Type.NUMBER },
    finMaxThickness: { type: Type.NUMBER },
    finMaxThicknessLoc: { type: Type.NUMBER },
    finSweepAngle: { type: Type.NUMBER },
    finenessRatio: { type: Type.NUMBER },
    noseFinenessRatio: { type: Type.NUMBER },
    thicknessToChordRatio: { type: Type.NUMBER }
  },
  required: ['bodyDiameter', 'bodyLength', 'cylindricalLength', 'noseLength', 'finCount', 'finRootChord', 'finTipChord', 'finSemiSpan']
};

export async function parseInpConfiguration(content: string): Promise<Partial<GeometryConfig> | null> {
  try {
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    const response = await ai.models.generateContent({
      model: 'gemini-3-pro-preview',
      contents: {
        parts: [
          {
            text: `Extract the physical dimensions and aerodynamic parameters from the following .inp configuration file. Ensure all values are in meters/degrees as specified. 

            .INP CONTENT:
            ${content}
            
            Return a structured JSON object.`
          }
        ]
      },
      config: {
        systemInstruction: "You are a Precision Aerospace Parser. Extract geometric data from text configurations into a unified aerodynamic JSON format. Map d to bodyDiameter, L_total to bodyLength, L_body to cylindricalLength, L_n to noseLength, S_ref to referenceArea, A_exit to nozzleExitArea, n_fins to finCount, c_r to finRootChord, c_t to finTipChord, b to finSemiSpan, t_max to finMaxThickness, x_t to finMaxThicknessLoc, Lambda_LE to finSweepAngle, f to finenessRatio, Rn to noseFinenessRatio, t_c to thicknessToChordRatio.",
        responseMimeType: "application/json",
        responseSchema: geometryConfigSchema
      }
    });

    const result = JSON.parse(response.text || '{}');
    return result as Partial<GeometryConfig>;
  } catch (error) {
    console.error("INP Parsing Error:", error);
    return null;
  }
}

export async function analyzeCADModel(imageB64: string): Promise<CustomAeroData | null> {
  try {
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    const response = await ai.models.generateContent({
      model: 'gemini-3-pro-preview',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'image/jpeg',
              data: imageB64
            }
          },
          {
            text: "Perform a high-fidelity aerodynamic audit of this 3D model. Identify: 1. Nose bluntness/taper. 2. Fin surface area and planform. 3. Total fuselage wetted area. Estimate CD components: Parasitic (friction+form), Base drag, and expected Induced drag at 5 deg AoA. Return structured JSON."
          }
        ]
      },
      config: {
        systemInstruction: "You are an Aerospace CAD Analysis AI. You extract physical dimensions and aero-coefficients from visual inputs of 3D models. Ensure the sum of drag components matches the total cd0.",
        responseMimeType: "application/json",
        responseSchema: cadAnalysisSchema
      }
    });

    const result = JSON.parse(response.text || '{}');
    return result as CustomAeroData;
  } catch (error) {
    console.error("CAD Analysis Error:", error);
    return null;
  }
}

export async function processAeroRequest(prompt: string, geo: GeometryConfig, tunnel: TunnelConfig) {
  try {
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

    // CRITICAL: Do NOT stringify the entire geo object because it contains customMesh (BufferGeometry),
    // which can be millions of tokens and cause API errors.
    const { customMesh, ...sanitizedGeo } = geo;

    const response = await ai.models.generateContent({
      model: 'gemini-3-pro-preview',
      contents: {
        parts: [
          {
            text: `User Query: "${prompt}". 
            
            Current Design Parameters:
            ${JSON.stringify(sanitizedGeo, null, 2)}
            
            Current Tunnel/Environment State:
            ${JSON.stringify(tunnel, null, 2)}
            
            Provide engineering feedback and optimization suggestions.`
          }
        ]
      },
      config: {
        systemInstruction: "You are the primary Trajectory Lab advisor. Help users optimize their rocket designs for stability and low drag. You receive current geometry parameters and tunnel conditions. Provide technical, accurate aerospace engineering advice.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            explanation: { type: Type.STRING },
            suggestedGeometry: { 
              type: Type.OBJECT, 
              properties: { 
                finSpan: { type: Type.NUMBER },
                bodyLength: { type: Type.NUMBER },
                finRootChord: { type: Type.NUMBER },
                finTipChord: { type: Type.NUMBER }
              } 
            }
          },
          required: ['explanation']
        }
      }
    });
    return JSON.parse(response.text || '{}');
  } catch (error) {
    console.error("Gemini Advisor Error:", error);
    return null;
  }
}
