/**
 * Output Router Handler
 * Routes data to configured output targets based on state machine options
 */

import { OutputRouter } from '../services/output-router-service.js';

/**
 * Route data to configured outputs
 * @param {Object} event - Contains data and outputConfig from state machine
 * @param {Object} context - Lambda execution context
 * @returns {Object} Routing results with dataRouted flag for state trimming
 */
export const handler = async (event, context) => {
  console.log('📤 Output Router started', {
    requestId: context.awsRequestId,
    outputType: event.outputConfig?.type || 'unknown'
  });

  try {
    const { data, outputConfig } = event;

    if (!data) {
      throw new Error('No data provided for routing');
    }

    if (!outputConfig) {
      throw new Error('No output configuration provided');
    }

    // Instantiate router with config
    const router = new OutputRouter(outputConfig);
    const result = await router.route(data);

    console.log('✅ Output routing successful', {
      outputType: outputConfig.type,
      itemCount: Array.isArray(data) ? data.length : 1
    });

    return {
      success: true,
      outputType: outputConfig.type,
      dataRouted: true, // Signal to state machine that data can be trimmed
      itemsRouted: Array.isArray(data) ? data.length : 1,
      result
    };

  } catch (error) {
    console.error('❌ Output routing failed:', error);

    return {
      success: false,
      dataRouted: false,
      error: error.message,
      stack: error.stack
    };
  }
};

export default handler;
