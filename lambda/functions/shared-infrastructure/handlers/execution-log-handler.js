/**
 * Execution Log Handler
 * Lambda functions for logging state machine execution lifecycle
 */

import { 
  logExecutionStart, 
  logExecutionEvent,
  updateExecutionMetrics,
  logExecutionSuccess,
  logExecutionFailure,
  getExecutionLog
} from '/opt/nodejs/lib/execution-logger.js';

const EXECUTION_LOG_TABLE = process.env.EXECUTION_LOG_TABLE;

/**
 * Log execution start
 * Called at the beginning of state machine execution
 */
export const logStart = async (event) => {
  const { executionId, input } = event;
  
  console.log(`📊 Logging execution start: ${executionId}`);
  
  const result = await logExecutionStart(
    executionId,
    input?.options || {},
    EXECUTION_LOG_TABLE
  );
  
  return {
    success: true,
    executionId,
    loggedAt: result.timestamp
  };
};

/**
 * Log execution event
 * Called at various points during execution
 */
export const logEvent = async (event) => {
  const { executionId, eventName, details } = event;
  
  console.log(`📊 Logging event: ${eventName} for ${executionId}`);
  
  await logExecutionEvent(
    executionId,
    eventName,
    details || {},
    EXECUTION_LOG_TABLE
  );
  
  return {
    success: true,
    executionId,
    event: eventName
  };
};

/**
 * Update execution metrics
 * Called periodically to update resource counts
 */
export const updateMetrics = async (event) => {
  const { executionId, metrics } = event;
  
  console.log(`📊 Updating metrics for ${executionId}`);
  
  await updateExecutionMetrics(
    executionId,
    metrics,
    EXECUTION_LOG_TABLE
  );
  
  return {
    success: true,
    executionId,
    metrics
  };
};

/**
 * Log execution completion (success)
 * Called when state machine completes successfully
 */
export const logSuccess = async (event) => {
  const { executionId, finalMetrics } = event;
  
  console.log(`✅ Logging successful completion: ${executionId}`);
  
  await logExecutionSuccess(
    executionId,
    finalMetrics,
    EXECUTION_LOG_TABLE
  );
  
  return {
    success: true,
    executionId,
    status: 'SUCCEEDED'
  };
};

/**
 * Log execution failure
 * Called when state machine fails
 */
export const logFailure = async (event) => {
  const { executionId, error } = event;
  
  console.log(`❌ Logging execution failure: ${executionId}`);
  
  await logExecutionFailure(
    executionId,
    error || { message: 'Unknown error' },
    EXECUTION_LOG_TABLE
  );
  
  return {
    success: true,
    executionId,
    status: 'FAILED'
  };
};

/**
 * Get execution log
 * Retrieve execution log for replay or analysis
 */
export const getLog = async (event) => {
  const { executionId } = event;
  
  console.log(`📖 Retrieving execution log: ${executionId}`);
  
  const log = await getExecutionLog(executionId, EXECUTION_LOG_TABLE);
  
  if (!log) {
    throw new Error(`Execution log not found: ${executionId}`);
  }
  
  return {
    success: true,
    executionId,
    log
  };
};

/**
 * Replay execution
 * Trigger new execution with same input as previous execution
 */
export const replayExecution = async (event) => {
  const { executionId } = event;
  
  console.log(`🔄 Replaying execution: ${executionId}`);
  
  // Get original execution log
  const log = await getExecutionLog(executionId, EXECUTION_LOG_TABLE);
  
  if (!log) {
    throw new Error(`Cannot replay - execution log not found: ${executionId}`);
  }
  
  if (!log.input) {
    throw new Error(`Cannot replay - no input found in execution log: ${executionId}`);
  }
  
  // Import Step Functions SDK
  const { SFNClient, StartExecutionCommand } = await import('@aws-sdk/client-sfn');
  const sfnClient = new SFNClient({});
  
  // Start new execution with same input
  const newExecutionName = `replay-${executionId}-${Date.now()}`;
  const stateMachineArn = process.env.STATE_MACHINE_ARN;
  
  const command = new StartExecutionCommand({
    stateMachineArn,
    name: newExecutionName,
    input: JSON.stringify(log.input)
  });
  
  const result = await sfnClient.send(command);
  
  console.log(`✅ Replay started: ${newExecutionName}`);
  
  return {
    success: true,
    originalExecutionId: executionId,
    replayExecutionId: newExecutionName,
    replayExecutionArn: result.executionArn
  };
};

export default {
  logStart,
  logEvent,
  updateMetrics,
  logSuccess,
  logFailure,
  getLog,
  replayExecution
};
