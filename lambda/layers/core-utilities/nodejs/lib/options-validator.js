/**
 * Options Validator
 * Validates and provides defaults for state machine execution options
 */

import { validateTargeting } from './execution-targeting.js';
import { validateSearchParams } from './fhir-search-builder.js';

/**
 * Default options
 */
const DEFAULTS = {
  // Authentication
  authUrl: 'https://api.secure.thoroughcare.com/oauth/token',
  resourceApiUrl: null, // Will use value from Secrets Manager if not provided
  
  // Data control
  readLog: false,
  windowSize: 1000, // Max supported by TC API
  maxResources: 10000,
  
  // Filtering
  filter: {
    org: null,
    patient: null
  },
  
  // Logging
  log: true,
  verbose: false,
  
  // Output
  output: {
    target: 'sqs',
    sqs: {
      queueUrl: null, // Must be provided or from env
      batchSize: 10
    }
  }
};

/**
 * Output target schemas
 */
const OUTPUT_SCHEMAS = {
  sqs: {
    required: ['queueUrl'],
    optional: ['batchSize']
  },
  eventbus: {
    required: ['eventBusName'],
    optional: ['source', 'detailType']
  },
  dynamodb: {
    required: ['tableName'],
    optional: ['batchSize']
  },
  cloudwatch: {
    required: ['logGroupName', 'logStreamName'],
    optional: []
  },
  lambda: {
    required: ['functionArn'],
    optional: ['invocationType']
  },
  multi: {
    required: ['targets'],
    optional: []
  }
};

/**
 * Validate options object
 * @param {Object} options - User-provided options
 * @param {Object} env - Environment variables (for defaults)
 * @returns {Object} Validated and normalized options
 * @throws {Error} if validation fails
 */
export function validateOptions(options = {}, env = process.env) {
  const validated = { ...DEFAULTS };
  
  // Merge user options with defaults
  Object.keys(options).forEach(key => {
    if (options[key] !== undefined && options[key] !== null) {
      validated[key] = options[key];
    }
  });
  
  // Validate specific fields
  if (validated.authUrl) validateAuthUrl(validated.authUrl);
  if (validated.windowSize) validateWindowSize(validated.windowSize);
  if (validated.maxResources) validateMaxResources(validated.maxResources);
  if (validated.filter) validateFilter(validated.filter);
  if (validated.output) validateOutput(validated.output, env);
  
  // Validate new Phase 4 options
  if (validated.targeting) {
    const targetingValidation = validateTargeting(validated.targeting);
    if (!targetingValidation.valid) {
      throw new Error(`Targeting validation failed: ${targetingValidation.errors.join(', ')}`);
    }
  }
  
  if (validated.filters) {
    validateFilters(validated.filters);
  }
  
  return validated;
}

/**
 * Validate authentication URL
 * @param {string} authUrl
 * @throws {Error} if invalid
 */
function validateAuthUrl(authUrl) {
  if (!authUrl || typeof authUrl !== 'string') {
    throw new Error('authUrl must be a non-empty string');
  }
  
  try {
    new URL(authUrl);
  } catch (error) {
    throw new Error(`Invalid authUrl: ${authUrl}`);
  }
}

/**
 * Validate window size
 * @param {number} windowSize
 * @throws {Error} if invalid
 */
function validateWindowSize(windowSize) {
  if (typeof windowSize !== 'number' || windowSize < 1 || windowSize > 1000) {
    throw new Error('windowSize must be a number between 1 and 1000');
  }
}

/**
 * Validate max resources
 * @param {number} maxResources
 * @throws {Error} if invalid
 */
function validateMaxResources(maxResources) {
  if (typeof maxResources !== 'number' || maxResources < 1) {
    throw new Error('maxResources must be a positive number');
  }
}

/**
 * Validate filter options (legacy)
 * @param {Object} filter
 * @throws {Error} if invalid
 */
function validateFilter(filter) {
  if (!filter || typeof filter !== 'object') {
    throw new Error('filter must be an object');
  }
  
  // Validate org filter
  if (filter.org !== null && filter.org !== undefined) {
    if (!Array.isArray(filter.org)) {
      throw new Error('filter.org must be an array of organization IDs');
    }
    if (filter.org.length === 0) {
      throw new Error('filter.org must not be empty');
    }
  }
  
  // Validate patient filter
  if (filter.patient !== null && filter.patient !== undefined) {
    if (!Array.isArray(filter.patient)) {
      throw new Error('filter.patient must be an array of patient IDs');
    }
    if (filter.patient.length === 0) {
      throw new Error('filter.patient must not be empty');
    }
  }
}

/**
 * Validate filters configuration (Phase 4)
 * @param {Object} filters
 * @throws {Error} if invalid
 */
function validateFilters(filters) {
  if (!filters || typeof filters !== 'object') {
    throw new Error('filters must be an object');
  }
  
  // Validate dateRange
  if (filters.dateRange) {
    validateDateRange(filters.dateRange);
  }
  
  // Validate resourceFilters
  if (filters.resourceFilters) {
    if (typeof filters.resourceFilters !== 'object') {
      throw new Error('filters.resourceFilters must be an object');
    }
    
    // Validate each resource type's filters
    for (const [resourceType, resourceFilters] of Object.entries(filters.resourceFilters)) {
      const validation = validateSearchParams(resourceType, resourceFilters);
      if (!validation.valid) {
        throw new Error(`Invalid filters for ${resourceType}: ${validation.errors.join(', ')}`);
      }
    }
  }
  
  // Validate modifiedSince
  if (filters.modifiedSince) {
    if (typeof filters.modifiedSince !== 'string') {
      throw new Error('filters.modifiedSince must be a date string (YYYY-MM-DD)');
    }
    // Validate date format
    if (!/^\d{4}-\d{2}-\d{2}$/.test(filters.modifiedSince)) {
      throw new Error('filters.modifiedSince must be in YYYY-MM-DD format');
    }
  }
  
  // Validate sort
  if (filters.sort !== undefined && typeof filters.sort !== 'string' && !Array.isArray(filters.sort)) {
    throw new Error('filters.sort must be a string or array of strings');
  }
}

/**
 * Validate date range configuration
 * @param {Object} dateRange
 * @throws {Error} if invalid
 */
function validateDateRange(dateRange) {
  if (typeof dateRange !== 'object') {
    throw new Error('filters.dateRange must be an object');
  }
  
  const { start, end, field } = dateRange;
  
  // Validate start date
  if (start !== undefined) {
    if (typeof start !== 'string') {
      throw new Error('filters.dateRange.start must be a date string');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) {
      throw new Error('filters.dateRange.start must be in YYYY-MM-DD format');
    }
  }
  
  // Validate end date
  if (end !== undefined) {
    if (typeof end !== 'string') {
      throw new Error('filters.dateRange.end must be a date string');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) {
      throw new Error('filters.dateRange.end must be in YYYY-MM-DD format');
    }
  }
  
  // Validate field (if specified)
  if (field !== undefined && typeof field !== 'string') {
    throw new Error('filters.dateRange.field must be a string');
  }
  
  // At least one of start or end must be specified
  if (!start && !end) {
    throw new Error('filters.dateRange must specify at least start or end');
  }
}

/**
 * Validate output configuration
 * @param {Object} output
 * @param {Object} env
 * @throws {Error} if invalid
 */
function validateOutput(output, env) {
  if (!output || typeof output !== 'object') {
    throw new Error('output must be an object');
  }
  
  const { target } = output;
  
  if (!target || typeof target !== 'string') {
    throw new Error('output.target must be a non-empty string');
  }
  
  const schema = OUTPUT_SCHEMAS[target];
  if (!schema) {
    throw new Error(`Unknown output target: ${target}. Valid targets: ${Object.keys(OUTPUT_SCHEMAS).join(', ')}`);
  }
  
  // Special handling for multi target
  if (target === 'multi') {
    validateMultiOutput(output.multi);
    return;
  }
  
  // Get target-specific config
  const targetConfig = output[target];
  
  if (!targetConfig || typeof targetConfig !== 'object') {
    throw new Error(`output.${target} configuration is required`);
  }
  
  // Check required fields
  for (const field of schema.required) {
    if (!targetConfig[field]) {
      // Special case: queueUrl can come from environment
      if (field === 'queueUrl' && env.DEFAULT_QUEUE_URL) {
        targetConfig[field] = env.DEFAULT_QUEUE_URL;
        continue;
      }
      
      throw new Error(`output.${target}.${field} is required`);
    }
  }
  
  // Validate specific target types
  if (target === 'sqs') {
    validateSQSOutput(targetConfig);
  } else if (target === 'eventbus') {
    validateEventBusOutput(targetConfig);
  } else if (target === 'dynamodb') {
    validateDynamoDBOutput(targetConfig);
  } else if (target === 'cloudwatch') {
    validateCloudWatchOutput(targetConfig);
  } else if (target === 'lambda') {
    validateLambdaOutput(targetConfig);
  }
}

/**
 * Validate SQS output configuration
 * @param {Object} config
 */
function validateSQSOutput(config) {
  if (config.batchSize && (config.batchSize < 1 || config.batchSize > 10)) {
    throw new Error('SQS batchSize must be between 1 and 10');
  }
}

/**
 * Validate EventBridge output configuration
 * @param {Object} config
 */
function validateEventBusOutput(config) {
  if (config.source && typeof config.source !== 'string') {
    throw new Error('EventBridge source must be a string');
  }
  if (config.detailType && typeof config.detailType !== 'string') {
    throw new Error('EventBridge detailType must be a string');
  }
}

/**
 * Validate DynamoDB output configuration
 * @param {Object} config
 */
function validateDynamoDBOutput(config) {
  if (config.batchSize && (config.batchSize < 1 || config.batchSize > 25)) {
    throw new Error('DynamoDB batchSize must be between 1 and 25');
  }
}

/**
 * Validate CloudWatch output configuration
 * @param {Object} config
 */
function validateCloudWatchOutput(config) {
  // logGroupName and logStreamName are already checked as required
  // Can add additional validation here if needed
}

/**
 * Validate Lambda output configuration
 * @param {Object} config
 */
function validateLambdaOutput(config) {
  if (config.invocationType && !['Event', 'RequestResponse'].includes(config.invocationType)) {
    throw new Error('Lambda invocationType must be "Event" or "RequestResponse"');
  }
}

/**
 * Validate multi-target output configuration
 * @param {Array} targets
 */
function validateMultiOutput(targets) {
  if (!Array.isArray(targets)) {
    throw new Error('output.multi must be an array of target configurations');
  }
  
  if (targets.length === 0) {
    throw new Error('output.multi must contain at least one target');
  }
  
  // Recursively validate each target
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    if (!target.target) {
      throw new Error(`output.multi[${i}] must have a target property`);
    }
    if (target.target === 'multi') {
      throw new Error('Nested multi targets are not allowed');
    }
    
    // Validate this target's configuration
    validateOutput({ target: target.target, [target.target]: target.config }, {});
  }
}

/**
 * Get default options
 * @returns {Object}
 */
export function getDefaults() {
  return JSON.parse(JSON.stringify(DEFAULTS)); // Deep clone
}

/**
 * Merge options with environment-specific defaults
 * @param {Object} options
 * @param {string} environment - e.g., 'dev', 'test', 'prod'
 * @returns {Object}
 */
export function mergeWithEnvironment(options, environment) {
  // Could load environment-specific defaults from config
  // For now, just pass through
  return options;
}
