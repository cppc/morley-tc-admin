/**
 * State Management Utilities
 * Provides canonical state structure and transformation helpers for Step Functions
 */

import { ulid } from 'ulid';

/**
 * Canonical State Structure for TC Polling State Machine
 * 
 * @typedef {Object} CanonicalState
 * @property {Context} context - Execution context (immutable during execution)
 * @property {Workflow} workflow - Workflow control and step data
 * @property {Data} data - Domain data (token, resources, etc.)
 */

/**
 * Initialize a new canonical state structure
 * @param {Object} options - User-provided options
 * @returns {CanonicalState}
 */
export function initializeState(options = {}) {
  return {
    context: {
      executionId: ulid(),
      startTime: new Date().toISOString(),
      options: options
    },
    workflow: {
      currentStep: 'Initialize',
      stepData: {},
      pagination: {
        currentResource: null,
        currentPage: 1,
        totalRetrieved: 0,
        nextUrl: null,
        hasMore: false
      },
      statistics: {
        requests: 0,
        organizations: 0,
        patients: 0,
        observations: 0,
        startTime: new Date().toISOString()
      }
    },
    data: {
      token: null,
      organizations: [],
      patients: [],
      observations: []
    }
  };
}

/**
 * Update workflow step
 * @param {CanonicalState} state
 * @param {string} stepName
 * @param {Object} stepData
 * @returns {CanonicalState}
 */
export function updateStep(state, stepName, stepData = {}) {
  return {
    ...state,
    workflow: {
      ...state.workflow,
      currentStep: stepName,
      stepData
    }
  };
}

/**
 * Update pagination state
 * @param {CanonicalState} state
 * @param {Object} paginationData
 * @returns {CanonicalState}
 */
export function updatePagination(state, paginationData) {
  return {
    ...state,
    workflow: {
      ...state.workflow,
      pagination: {
        ...state.workflow.pagination,
        ...paginationData
      }
    }
  };
}

/**
 * Update statistics
 * @param {CanonicalState} state
 * @param {Object} stats
 * @returns {CanonicalState}
 */
export function updateStatistics(state, stats) {
  return {
    ...state,
    workflow: {
      ...state.workflow,
      statistics: {
        ...state.workflow.statistics,
        ...stats
      }
    }
  };
}

/**
 * Set authentication token
 * @param {CanonicalState} state
 * @param {Object} token
 * @returns {CanonicalState}
 */
export function setToken(state, token) {
  return {
    ...state,
    data: {
      ...state.data,
      token
    }
  };
}

/**
 * Add resources to state
 * @param {CanonicalState} state
 * @param {string} resourceType - 'organizations', 'patients', 'observations'
 * @param {Array} resources
 * @returns {CanonicalState}
 */
export function addResources(state, resourceType, resources) {
  if (!['organizations', 'patients', 'observations'].includes(resourceType)) {
    throw new Error(`Invalid resource type: ${resourceType}`);
  }

  return {
    ...state,
    data: {
      ...state.data,
      [resourceType]: [...state.data[resourceType], ...resources]
    }
  };
}

/**
 * Get option value with default
 * @param {CanonicalState} state
 * @param {string} path - Dot notation path (e.g., 'output.target')
 * @param {*} defaultValue
 * @returns {*}
 */
export function getOption(state, path, defaultValue = null) {
  const keys = path.split('.');
  let value = state.context.options;
  
  for (const key of keys) {
    if (value && typeof value === 'object' && key in value) {
      value = value[key];
    } else {
      return defaultValue;
    }
  }
  
  return value;
}

/**
 * Check if pagination should continue
 * @param {CanonicalState} state
 * @returns {boolean}
 */
export function shouldContinuePagination(state) {
  const { pagination, statistics } = state.workflow;
  const maxResources = getOption(state, 'maxResources', 10000);
  
  return (
    pagination.hasMore &&
    pagination.nextUrl &&
    statistics[pagination.currentResource] < maxResources
  );
}

/**
 * Validate state structure
 * @param {Object} state
 * @returns {boolean}
 * @throws {Error} if invalid
 */
export function validateState(state) {
  if (!state || typeof state !== 'object') {
    throw new Error('State must be an object');
  }

  // Required top-level keys
  const requiredKeys = ['context', 'workflow', 'data'];
  for (const key of requiredKeys) {
    if (!(key in state)) {
      throw new Error(`Missing required state key: ${key}`);
    }
  }

  // Validate context
  if (!state.context.executionId || !state.context.startTime) {
    throw new Error('Invalid context: missing executionId or startTime');
  }

  // Validate workflow
  if (!state.workflow.currentStep) {
    throw new Error('Invalid workflow: missing currentStep');
  }

  // Validate data structure
  if (!state.data.organizations || !Array.isArray(state.data.organizations)) {
    throw new Error('Invalid data: organizations must be an array');
  }

  return true;
}

/**
 * Extract Lambda event input from state
 * For Lambda functions that need specific data from state
 * @param {CanonicalState} state
 * @param {Array<string>} paths - Paths to extract (e.g., ['data.token', 'workflow.pagination'])
 * @returns {Object}
 */
export function extractForLambda(state, paths) {
  const result = {};
  
  for (const path of paths) {
    const keys = path.split('.');
    let value = state;
    
    for (const key of keys) {
      value = value?.[key];
    }
    
    // Store at the same path
    let target = result;
    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i];
      if (!target[key]) target[key] = {};
      target = target[key];
    }
    target[keys[keys.length - 1]] = value;
  }
  
  return result;
}

/**
 * Merge Lambda result back into state
 * @param {CanonicalState} state
 * @param {Object} lambdaResult
 * @param {string} resultPath - Where to merge result (e.g., 'data.token', 'workflow.pagination')
 * @returns {CanonicalState}
 */
export function mergeLambdaResult(state, lambdaResult, resultPath) {
  const keys = resultPath.split('.');
  const newState = JSON.parse(JSON.stringify(state)); // Deep clone
  
  let target = newState;
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    if (!target[key]) target[key] = {};
    target = target[key];
  }
  
  target[keys[keys.length - 1]] = lambdaResult;
  
  return newState;
}

/**
 * Create execution summary for logging
 * @param {CanonicalState} state
 * @returns {Object}
 */
export function createExecutionSummary(state) {
  const { context, workflow, data } = state;
  const endTime = new Date().toISOString();
  const duration = new Date(endTime) - new Date(context.startTime);
  
  return {
    executionId: context.executionId,
    startTime: context.startTime,
    endTime,
    durationMs: duration,
    statistics: {
      ...workflow.statistics,
      organizations: data.organizations.length,
      patients: data.patients.length,
      observations: data.observations.length
    },
    options: context.options,
    finalStep: workflow.currentStep
  };
}
