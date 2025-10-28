import {
  createHealthcareCodesHelpers,
  createHealthcareCodesService
} from '/opt/lib/api/assessments/healthcare-codes-service.js';
import {describe_code, labInfo, vitalsInfo} from '/opt/lib/api/assessments/diag-codes.js';

/**
 * Process items in batches with controlled concurrency to avoid socket exhaustion
 * @param {Array} items - Items to process
 * @param {Function} asyncFn - Async function to apply to each item
 * @param {number} concurrency - Maximum number of concurrent operations (default: 10)
 * @returns {Promise<Array>} Results array
 */
async function mapWithConcurrency(items, asyncFn, concurrency = 10) {
  const results = [];
  
  for (let i = 0; i < items.length; i += concurrency) {
    const batch = items.slice(i, i + concurrency);
    const batchResults = await Promise.all(batch.map(asyncFn));
    results.push(...batchResults);
  }
  
  return results;
}

// Global service instances - will be reused across Lambda invocations in the same execution context
let codesService;
let codesHelpers;
let panelCacheInitialized = false;

// Initialize services (happens once per execution context)
export async function initializeServices() {
  if (!codesService) {
    const tableName = process.env.HEALTHCARE_CODES_TABLE || 'healthcare-codes';
    const region = process.env.AWS_REGION || 'us-east-1';

    codesService = createHealthcareCodesService(tableName, region);
    codesHelpers = createHealthcareCodesHelpers(codesService);
    
    // Pre-build panel cache on cold start to avoid repeated calls
    if (!panelCacheInitialized) {
      await codesService.buildPanelCache();
      panelCacheInitialized = true;
      console.log('Panel cache initialized at Lambda startup');
    }
  }
}

export const getInterpCodes = async () => {
  return await codesHelpers.getInterpretationCodes()
}

export const getCodeBase = async (observations, patient) => {
  // Extract unique (system, code) pairs to minimize DynamoDB calls
  const uniqueCodes = [...new Set(observations.map(o => `${o.system}#${o.code}`))]
    .map(key => {
      const [system, code] = key.split('#');
      return { system, code };
    });

  console.log(`Processing ${observations.length} observations with ${uniqueCodes.length} unique codes`);

  // Single batch fetch for all unique codes - much more efficient than individual calls
  const standardCodes = await codesService.batchGetCodes(uniqueCodes);
  const standardCodesMap = standardCodes.reduce((acc, code) => {
    if (code) {
      acc[`${code.system}#${code.code}`] = code;
    }
    return acc;
  }, {});

  // Now process observations using the pre-fetched data
  const codeList = observations.map(o => {
    const {system, code, type, display} = o;
    const standardCode = standardCodesMap[`${system}#${code}`] || {};
    const classifierCode = getCodeDescription(patient.gender, system, code);

    let codeResult = {
      system,
      code,
      type,
      system_short: standardCode.system_short || SYSTEM_MAP[system],
    }
    if (type.startsWith('vital')) {
      codeResult.units = o.units ?? display;
      codeResult.display = standardCode.display;
      if (classifierCode.high) {
        codeResult.high = classifierCode.high;
        codeResult.low = classifierCode.low;
      }
    } else {
      codeResult.display = display ?? classifierCode.display ?? standardCode.display;
    }
    codeResult.assessmentKey = getCodeKey(type, system, code);
    return codeResult;
  });

  const codeBase = codeList.reduce((acc, c) => {
    const key = SYSTEM_MAP[c.system] + "#" + c.code;
    if (!acc[key]) {
      acc[key] = c;
    }
    return acc;
  }, {});

  return codeBase;
}

export const SYSTEM_MAP = {
  "loinc": "LOINC",
  "http://loinc.org": "LOINC",
  "https://api.secure.thoroughcare.com/v1/code_systems/measurement_types": "TC",
}

export const GENDER_MAP = {
  'male': 'M',
  'female': 'F',
}

export const getCodeData = async (system, code) => {
  const result = {};
  // console.debug("Code data for:", system, code);
  const codeData = await codesService.getCode(system, code);
  // console.debug("Code:", codeData);
  if (codeData) {
    result.code = codeData.code;
    result.display = result.display ?? codeData.display;
    result.system_short = codeData.system_short;
  }
  return result;
}

export const getCodeDescription = (gender, system, code) => {
  let result = {};
  // console.debug("Get code description:", gender, system, code);
  const codeDesc = describe_code(SYSTEM_MAP[system] ?? system, code);
  // console.debug("Code description:", codeDesc);

  if (codeDesc) {
    result.display = result.display ?? codeDesc.desc;
    if (codeDesc.high) {
      if (typeof codeDesc.high === 'object') {
        result.high = codeDesc.high[GENDER_MAP[gender.toLowerCase()]];
        result.low = codeDesc.low[GENDER_MAP[gender.toLowerCase()]];
      } else {
        result.high = codeDesc.high;
        result.low = codeDesc.low;
      }
    }
  }
  return result;
}

export const getCodeKey = (type, system, code) => {
  let assessmentKey = null;
  if (type.startsWith('vital')) {
    const codeInfo = vitalsInfo(SYSTEM_MAP[system] ?? '', code);
    // console.debug("Vital:", codeInfo);
    assessmentKey = codeInfo.cat;
  } else {
    const codeInfo = labInfo(SYSTEM_MAP[system] ?? '', code);
    // console.debug("Lab:", codeInfo);
    assessmentKey = codeInfo.cat;
  }
  return assessmentKey;
}

export const mapKey = k => SYSTEM_MAP[k.split('#')[0]] + "#" + k.split('#')[1];

export const getPanels = async (codeBase) => {
  // Get unique codes only - no need to look up the same code multiple times
  const uniqueCodes = Object.values(codeBase);
  const uniquePanelLookups = new Map();
  
  console.log(`Looking up panels for ${uniqueCodes.length} unique codes`);

  // Since panel cache is now pre-built, these lookups should be instant (from cache)
  // No async calls needed - getPanel is now synchronous lookup from cache
  for (const code of uniqueCodes) {
    const key = `${code.system}#${code.code}`;
    if (!uniquePanelLookups.has(key)) {
      const panel = await codesService.getPanel(code.system, code.code);
      uniquePanelLookups.set(key, [code, panel]);
    }
  }

  const allPanels = Array.from(uniquePanelLookups.values());
  console.debug("All panels:", allPanels);
  
  const validPanels = allPanels.filter(p => p[1] !== undefined);
  const uniquePanelCodes = [...new Set(validPanels.map(p => p[1]))];
  
  // Single batch fetch for all unique panel codes
  const panelData = uniquePanelCodes.length > 0 
    ? await codesService.batchGetCodes(uniquePanelCodes.map(p => ({
        system: p.split('#')[0],
        code: p.split('#')[1],
      })))
    : [];
    
  console.debug("Panel data:", panelData);
  const panelBase = panelData.reduce((panels, panel) => {
    if (panel && !panels[mapKey(panel.GSI1SK)]) {
      panels[mapKey(panel.GSI1SK)] = panel;
    }
    return panels;
  }, {});
  panelBase['vital-signs'] = {display: 'Vital Signs'}
  panelBase['laboratory'] = {display: 'Lab Results'}

  console.debug("--- Panel data:", panelBase);

  const panelMap = allPanels.reduce((pm, p) => {
    const [code, panel] = p;
    pm[`${SYSTEM_MAP[code.system]}#${code.code}`] = panel === undefined ? code.type : mapKey(panel);
    return pm;
  }, {});
  return {
    panels: panelBase,
    codeMap: panelMap,
  }
}

