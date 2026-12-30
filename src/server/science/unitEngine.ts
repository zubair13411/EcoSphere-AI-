import type { CanonicalUnit, ParameterDefinition, WaterParameterCode } from './scienceTypes';

export const DEFAULT_PARAMETER_DEFINITIONS: Record<WaterParameterCode, ParameterDefinition> = {
  PH: {
    code: 'PH',
    name: 'pH (Hydrogen Ion Activity)',
    canonicalUnit: 'dimensionless',
    description:
      'Negative base-10 logarithm of hydrogen ion activity; nonlinear indicator of acidity or alkalinity.',
    version: 1,
    minValid: 0.0,
    maxValid: 14.0,
    warnMin: 6.0,
    warnMax: 8.5,
    supportedUnits: ['dimensionless', 'pH', 'pH units'],
    scientificNotes:
      'pH is logarithmic (-log10[H+]) and must never be treated as a linear mass concentration.',
  },
  DO: {
    code: 'DO',
    name: 'Dissolved Oxygen',
    canonicalUnit: 'mg/L',
    description: 'Mass concentration of dissolved molecular oxygen in water.',
    version: 1,
    minValid: 0.0,
    maxValid: 25.0,
    warnMin: 4.0,
    warnMax: 12.0,
    supportedUnits: ['mg/L', 'g/L', 'ug/L', 'µg/L', 'ppm'],
    scientificNotes:
      'Distinguish measured DO concentration (mg/L) from calculated % saturation; never infer saturation without temperature, barometric pressure, and salinity.',
  },
  EC: {
    code: 'EC',
    name: 'Electrical Conductivity',
    canonicalUnit: 'µS/cm',
    description: 'Capacity of aqueous solution to conduct electrical current.',
    version: 1,
    minValid: 0.0,
    maxValid: 100000.0,
    warnMin: 50.0,
    warnMax: 1500.0,
    supportedUnits: ['µS/cm', 'uS/cm', 'mS/cm', 'S/m', 'dS/m'],
    scientificNotes:
      'Record reference temperature (typically 25 °C) and whether temperature compensation was applied by the instrument; never silently apply temperature correction.',
  },
  TURBIDITY: {
    code: 'TURBIDITY',
    name: 'Turbidity (Optical Scattering)',
    canonicalUnit: 'NTU',
    description: 'Optical measurement of suspended particulate light scattering/attenuation.',
    version: 1,
    minValid: 0.0,
    maxValid: 4000.0,
    warnMin: 0.0,
    warnMax: 50.0,
    supportedUnits: ['NTU', 'FNU', 'FTU', 'FAU'],
    scientificNotes:
      'NTU (white-light 90° nephelometry, EPA 180.1) and FNU (infrared 90° ISO 7027) are not strictly interchangeable across sediment/colored matrices.',
  },
  WATER_TEMPERATURE: {
    code: 'WATER_TEMPERATURE',
    name: 'Water Temperature',
    canonicalUnit: '°C',
    description: 'Kinetic water temperature influencing dissolved gas equilibria and conductivity.',
    version: 1,
    minValid: -5.0,
    maxValid: 50.0,
    warnMin: 0.0,
    warnMax: 35.0,
    supportedUnits: ['°C', 'C', 'degC', '°F', 'F', 'degF', 'K', 'kelvin'],
    scientificNotes:
      'Preserves original scale (°C, °F, K) and resolution alongside deterministic ITS-90 Celsius normalization.',
  },
};

export interface ConversionResult {
  canonicalValue: number;
  canonicalUnit: CanonicalUnit;
  conversionApplied: boolean;
  conversionFormula: string;
  turbidityConventionWarning?: string;
}

function normalizeUnitKey(unit: string): string {
  return unit.trim().replace(/\s+/g, '').toLowerCase();
}

export function convertToCanonicalUnit(
  parameter: WaterParameterCode,
  value: number,
  unit: string,
): ConversionResult {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Non-finite numeric measurement value: ${String(value)}`);
  }

  const def = DEFAULT_PARAMETER_DEFINITIONS[parameter];
  if (!def) {
    throw new Error(`Unknown water quality parameter code: ${String(parameter)}`);
  }

  const trimmed = unit.trim();
  if (!trimmed) {
    throw new Error(`Missing measurement unit for parameter ${parameter}.`);
  }
  const u = normalizeUnitKey(trimmed);

  switch (parameter) {
    case 'PH': {
      if (['dimensionless', 'ph', 'phunits', 'su', 'unitless'].includes(u)) {
        return {
          canonicalValue: value,
          canonicalUnit: 'dimensionless',
          conversionApplied: u !== 'dimensionless',
          conversionFormula: 'identity (dimensionless pH scale)',
        };
      }
      break;
    }

    case 'DO': {
      if (['mg/l', 'mgl-1', 'mg/litre', 'mg/liter'].includes(u)) {
        return {
          canonicalValue: value,
          canonicalUnit: 'mg/L',
          conversionApplied: false,
          conversionFormula: 'identity (mg/L)',
        };
      }
      if (['ppm'].includes(u)) {
        return {
          canonicalValue: value,
          canonicalUnit: 'mg/L',
          conversionApplied: true,
          conversionFormula: '1 ppm ≈ 1 mg/L (dilute aqueous assumption)',
        };
      }
      if (['g/l', 'g/litre', 'g/liter', 'gl-1'].includes(u)) {
        return {
          canonicalValue: Number((value * 1000.0).toPrecision(12)),
          canonicalUnit: 'mg/L',
          conversionApplied: true,
          conversionFormula: 'value * 1000 (g/L -> mg/L)',
        };
      }
      if (['ug/l', 'µg/l', 'ppb'].includes(u)) {
        return {
          canonicalValue: Number((value / 1000.0).toPrecision(12)),
          canonicalUnit: 'mg/L',
          conversionApplied: true,
          conversionFormula: 'value / 1000 (µg/L -> mg/L)',
        };
      }
      break;
    }

    case 'EC': {
      if (['µs/cm', 'us/cm', 'µscm-1', 'uscm-1'].includes(u)) {
        return {
          canonicalValue: value,
          canonicalUnit: 'µS/cm',
          conversionApplied: trimmed !== 'µS/cm',
          conversionFormula: 'identity (µS/cm)',
        };
      }
      if (['ms/cm', 'mscm-1', 'ds/m', 'dsm-1'].includes(u)) {
        return {
          canonicalValue: Number((value * 1000.0).toPrecision(12)),
          canonicalUnit: 'µS/cm',
          conversionApplied: true,
          conversionFormula: 'value * 1000 (mS/cm or dS/m -> µS/cm)',
        };
      }
      if (['s/m', 'sm-1'].includes(u)) {
        return {
          canonicalValue: Number((value * 10000.0).toPrecision(12)),
          canonicalUnit: 'µS/cm',
          conversionApplied: true,
          conversionFormula: 'value * 10000 (S/m -> µS/cm)',
        };
      }
      break;
    }

    case 'TURBIDITY': {
      if (u === 'ntu') {
        return {
          canonicalValue: value,
          canonicalUnit: 'NTU',
          conversionApplied: false,
          conversionFormula: 'identity (NTU)',
        };
      }
      if (['fnu', 'ftu', 'fau'].includes(u)) {
        return {
          canonicalValue: value,
          canonicalUnit: 'NTU',
          conversionApplied: true,
          conversionFormula: `1 ${trimmed} stored under canonical NTU reporting column with optical method qualification`,
          turbidityConventionWarning: `Reported in ${trimmed}, which uses a distinct optical geometry/wavelength from EPA 180.1 NTU and is not strictly equivalent without matrix calibration.`,
        };
      }
      break;
    }

    case 'WATER_TEMPERATURE': {
      if (['°c', 'c', 'degc', 'celsius'].includes(u)) {
        return {
          canonicalValue: value,
          canonicalUnit: '°C',
          conversionApplied: trimmed !== '°C',
          conversionFormula: 'identity (°C)',
        };
      }
      if (['°f', 'f', 'degf', 'fahrenheit'].includes(u)) {
        const celsius = (value - 32.0) * (5.0 / 9.0);
        return {
          canonicalValue: Number(celsius.toFixed(6)),
          canonicalUnit: '°C',
          conversionApplied: true,
          conversionFormula: '(value - 32) * 5/9 (°F -> °C)',
        };
      }
      if (['k', 'kelvin'].includes(u)) {
        const celsius = value - 273.15;
        return {
          canonicalValue: Number(celsius.toFixed(6)),
          canonicalUnit: '°C',
          conversionApplied: true,
          conversionFormula: 'value - 273.15 (K -> °C)',
        };
      }
      break;
    }
  }

  throw new Error(`Incompatible or unsupported unit '${unit}' for parameter ${parameter}`);
}
