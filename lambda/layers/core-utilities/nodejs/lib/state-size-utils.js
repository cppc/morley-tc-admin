/**
 * State Size Management Utilities
 * Monitors and manages Step Functions state size to stay within AWS limits
 */

const MAX_STATE_SIZE_BYTES = 262144; // 256 KB AWS limit
const WARNING_THRESHOLD_BYTES = 200000; // 195 KB - warn before hitting limit
const CRITICAL_THRESHOLD_BYTES = 240000; // 234 KB - aggressive trimming needed

/**
 * Calculate the size of state in bytes
 * @param {Object} state - The state object
 * @returns {number} Size in bytes
 */
export function calculateStateSize(state) {
  const stateJson = JSON.stringify(state);
  return Buffer.byteLength(stateJson, 'utf8');
}

/**
 * Check if state is approaching size limits
 * @param {Object} state
 * @returns {Object} Status with size info and recommendations
 */
export function checkStateSize(state) {
  const sizeBytes = calculateStateSize(state);
  const percentUsed = (sizeBytes / MAX_STATE_SIZE_BYTES) * 100;

  return {
    sizeBytes,
    maxBytes: MAX_STATE_SIZE_BYTES,
    percentUsed: Math.round(percentUsed * 100) / 100,
    status: sizeBytes >= CRITICAL_THRESHOLD_BYTES ? 'critical' :
            sizeBytes >= WARNING_THRESHOLD_BYTES ? 'warning' : 'ok',
    shouldTrim: sizeBytes >= WARNING_THRESHOLD_BYTES,
    remainingBytes: MAX_STATE_SIZE_BYTES - sizeBytes
  };
}

/**
 * Trim data arrays from state, keeping only essential info
 * @param {Object} state
 * @param {Object} options - Trimming options
 * @returns {Object} Trimmed state
 */
export function trimStateData(state, options = {}) {
  const {
    keepOrganizations = false,
    keepPatients = false,
    keepObservations = false,
    keepCounts = true
  } = options;

  const trimmed = JSON.parse(JSON.stringify(state)); // Deep clone

  if (!keepOrganizations && trimmed.data?.organizations) {
    const count = Array.isArray(trimmed.data.organizations) 
      ? trimmed.data.organizations.length 
      : trimmed.data.organizations.items?.length || 0;
    
    if (keepCounts) {
      trimmed.data.organizations = { count, trimmed: true };
    } else {
      delete trimmed.data.organizations;
    }
  }

  if (!keepPatients && trimmed.data?.patients) {
    const count = Array.isArray(trimmed.data.patients)
      ? trimmed.data.patients.length
      : trimmed.data.patients.items?.length || 0;
    
    if (keepCounts) {
      trimmed.data.patients = { count, trimmed: true };
    } else {
      delete trimmed.data.patients;
    }
  }

  if (!keepObservations && trimmed.data?.observations) {
    const count = Array.isArray(trimmed.data.observations)
      ? trimmed.data.observations.length
      : trimmed.data.observations.items?.length || 0;
    
    if (keepCounts) {
      trimmed.data.observations = { count, trimmed: true };
    } else {
      delete trimmed.data.observations;
    }
  }

  // Remove map iteration results (accumulated in orgPatients, patientObs)
  if (trimmed.data?.orgPatients) {
    const count = trimmed.data.orgPatients.length || 0;
    if (keepCounts) {
      trimmed.data.orgPatients = { count, trimmed: true };
    } else {
      delete trimmed.data.orgPatients;
    }
  }

  if (trimmed.data?.patientObs) {
    const count = trimmed.data.patientObs.length || 0;
    if (keepCounts) {
      trimmed.data.patientObs = { count, trimmed: true };
    } else {
      delete trimmed.data.patientObs;
    }
  }

  return trimmed;
}

/**
 * Smart trim - automatically trim based on state size
 * @param {Object} state
 * @returns {Object} Trimmed state with metadata
 */
export function smartTrim(state) {
  const sizeCheck = checkStateSize(state);

  if (!sizeCheck.shouldTrim) {
    return { state, trimmed: false, ...sizeCheck };
  }

  console.log(`⚠️  State size ${sizeCheck.sizeBytes} bytes (${sizeCheck.percentUsed}%) - trimming...`);

  // Progressive trimming strategy
  let trimmed = state;
  let iteration = 0;
  const maxIterations = 5;

  while (iteration < maxIterations) {
    const currentSize = calculateStateSize(trimmed);
    
    if (currentSize < WARNING_THRESHOLD_BYTES) {
      break;
    }

    // Trim more aggressively each iteration
    if (iteration === 0) {
      // First: remove accumulated map results
      trimmed = trimStateData(trimmed, {
        keepOrganizations: true,
        keepPatients: true,
        keepObservations: true,
        keepCounts: true
      });
    } else if (iteration === 1) {
      // Second: trim observations (usually largest)
      trimmed = trimStateData(trimmed, {
        keepOrganizations: true,
        keepPatients: true,
        keepObservations: false,
        keepCounts: true
      });
    } else if (iteration === 2) {
      // Third: trim patients too
      trimmed = trimStateData(trimmed, {
        keepOrganizations: true,
        keepPatients: false,
        keepObservations: false,
        keepCounts: true
      });
    } else {
      // Final: trim everything, keep only counts
      trimmed = trimStateData(trimmed, {
        keepOrganizations: false,
        keepPatients: false,
        keepObservations: false,
        keepCounts: true
      });
    }

    iteration++;
  }

  const finalSize = calculateStateSize(trimmed);
  const bytesFreed = sizeCheck.sizeBytes - finalSize;

  console.log(`✅ Trimmed state: ${sizeCheck.sizeBytes} → ${finalSize} bytes (freed ${bytesFreed} bytes)`);

  return {
    state: trimmed,
    trimmed: true,
    iterations: iteration,
    originalSize: sizeCheck.sizeBytes,
    finalSize,
    bytesFreed,
    percentUsed: Math.round((finalSize / MAX_STATE_SIZE_BYTES) * 100 * 100) / 100
  };
}

/**
 * Create a minimal context for map iterations
 * Keeps only what's needed for the current processing context
 * @param {Object} fullState - The complete state
 * @param {Object} itemContext - Context for current item (org, patient, etc.)
 * @returns {Object} Minimal state for iteration
 */
export function createIterationContext(fullState, itemContext) {
  return {
    // Keep essential context
    executionId: fullState.context?.executionId,
    options: fullState.context?.options,
    token: fullState.data?.token,
    
    // Add current item context
    ...itemContext,
    
    // Track where we are
    workflow: {
      currentStep: fullState.workflow?.currentStep,
      statistics: fullState.workflow?.statistics
    }
  };
}

/**
 * Log state size for monitoring
 * @param {Object} state
 * @param {string} stepName
 */
export function logStateSize(state, stepName) {
  const sizeCheck = checkStateSize(state);
  
  const emoji = sizeCheck.status === 'critical' ? '🔴' :
                sizeCheck.status === 'warning' ? '🟡' : '🟢';
  
  console.log(`${emoji} State size at ${stepName}: ${sizeCheck.sizeBytes} bytes (${sizeCheck.percentUsed}% used)`);
  
  if (sizeCheck.status !== 'ok') {
    console.warn(`⚠️  State size ${sizeCheck.status}: ${sizeCheck.remainingBytes} bytes remaining`);
  }
  
  return sizeCheck;
}

/**
 * Estimate size impact of adding data
 * @param {Object} state
 * @param {any} dataToAdd
 * @returns {Object} Impact analysis
 */
export function estimateAddition(state, dataToAdd) {
  const currentSize = calculateStateSize(state);
  const dataSize = Buffer.byteLength(JSON.stringify(dataToAdd), 'utf8');
  const projectedSize = currentSize + dataSize;
  const wouldExceed = projectedSize > MAX_STATE_SIZE_BYTES;
  
  return {
    currentSize,
    dataSize,
    projectedSize,
    wouldExceed,
    percentUsed: Math.round((projectedSize / MAX_STATE_SIZE_BYTES) * 100 * 100) / 100,
    recommendation: wouldExceed ? 'trim-before-adding' : 'safe-to-add'
  };
}
