import { bahGroups as groups2026, type BahGroup } from './bah-2026';

// San Antonio TX285 monthly BAH, effective January 1, 2027.
// DTMO rates cross-checked against the TX285 table reproduced by Veteran.com
// and the Joint Base San Antonio comparison published by PCS Calculator.
export const BAH_2027_EFFECTIVE = 'January 1, 2027';

const rates2027: Record<string, [number, number]> = {
  'E-1': [1746, 1335],
  'E-2': [1746, 1335],
  'E-3': [1746, 1335],
  'E-4': [1746, 1335],
  'E-5': [1818, 1551],
  'E-6': [2061, 1674],
  'E-7': [2079, 1749],
  'E-8': [2088, 1872],
  'E-9': [2127, 1935],
  'W-1': [2076, 1737],
  'W-2': [2085, 1869],
  'W-3': [2097, 1944],
  'W-4': [2148, 2052],
  'W-5': [2244, 2064],
  'O-1E': [2082, 1815],
  'O-2E': [2091, 1920],
  'O-3E': [2163, 2049],
  'O-1': [1857, 1671],
  'O-2': [2058, 1800],
  'O-3': [2094, 1968],
  'O-4': [2271, 2055],
  'O-5': [2421, 2067],
  'O-6': [2436, 2070],
  'O-7 & above': [2451, 2079],
};

export const bahGroups2027: BahGroup[] = groups2026.map(({ label, rows }) => ({
  label,
  rows: rows.map(({ grade }) => {
    const [withDeps, withoutDeps] = rates2027[grade];
    return { grade, withDeps, withoutDeps };
  }),
}));
