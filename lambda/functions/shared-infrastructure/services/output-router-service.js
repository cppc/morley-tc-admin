/**
 * Output Router Service
 * Routes processed data to configured output targets
 */

import { SQSClient, SendMessageBatchCommand } from '@aws-sdk/client-sqs';
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, BatchWriteCommand } from '@aws-sdk/lib-dynamodb';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import { CloudWatchLogsClient, PutLogEventsCommand, CreateLogStreamCommand } from '@aws-sdk/client-cloudwatch-logs';

/**
 * Output Router - routes data to configured target(s)
 */
export class OutputRouter {
  constructor(outputConfig) {
    this.config = outputConfig;
    this.type = outputConfig.type || 'sqs';
  }

  /**
   * Route data to configured output target
   * @param {Array|Object} data - Data to route
   * @returns {Promise<Object>} Result with type and counts
   */
  async route(data) {
    const dataArray = Array.isArray(data) ? data : [data];
    
    console.log(`📤 Routing ${dataArray.length} items to ${this.type}`);

    const handlers = {
      'sqs': () => this.toSQS(dataArray),
      'eventbridge': () => this.toEventBridge(dataArray),
      'dynamodb': () => this.toDynamoDB(dataArray),
      'cloudwatch': () => this.toCloudWatch(dataArray),
      'lambda': () => this.toLambda(dataArray),
      'multi': () => this.toMultiple(dataArray)
    };

    const handler = handlers[this.type];
    if (!handler) {
      throw new Error(`Unknown output type: ${this.type}`);
    }

    try {
      const result = await handler();
      console.log(`✅ Successfully routed to ${this.type}:`, result);
      return result;
    } catch (error) {
      console.error(`❌ Failed to route to ${this.type}:`, error);
      throw error;
    }
  }

  /**
   * Route to SQS queue
   */
  async toSQS(data) {
    const client = new SQSClient({});
    const queueUrl = this.config.queueUrl || process.env.DEFAULT_QUEUE_URL;
    const batchSize = this.config.batchSize || 10;
    
    if (!queueUrl) {
      throw new Error('SQS queueUrl is required');
    }

    const batches = this.batchData(data, batchSize);
    let totalSent = 0;

    for (const batch of batches) {
      const command = new SendMessageBatchCommand({
        QueueUrl: queueUrl,
        Entries: batch.map((item, idx) => ({
          Id: `${idx}`,
          MessageBody: JSON.stringify(item)
        }))
      });

      const response = await client.send(command);
      totalSent += (response.Successful?.length || 0);

      if (response.Failed?.length > 0) {
        console.warn(`⚠️  ${response.Failed.length} messages failed to send to SQS`);
      }
    }

    return {
      target: 'sqs',
      queueUrl,
      sent: totalSent,
      total: data.length
    };
  }

  /**
   * Route to EventBridge
   */
  async toEventBridge(data) {
    const client = new EventBridgeClient({});

    if (!this.config.eventBusName) {
      throw new Error('EventBridge eventBusName is required');
    }

    // EventBridge has 10 events per PutEvents call limit
    const batches = this.batchData(data, 10);
    let totalSent = 0;

    for (const batch of batches) {
      const command = new PutEventsCommand({
        Entries: batch.map(item => ({
          EventBusName: this.config.eventBusName || 'default',
          Source: this.config.source || 'tc.polling',
          DetailType: this.config.detailType || 'PatientUpdate',
          Detail: JSON.stringify(item),
          Time: new Date()
        }))
      });

      const response = await client.send(command);
      totalSent += (batch.length - (response.FailedEntryCount || 0));

      if (response.FailedEntryCount > 0) {
        console.warn(`⚠️  ${response.FailedEntryCount} events failed to send to EventBridge`);
      }
    }

    return {
      target: 'eventbridge',
      eventBusName: this.config.eventBusName,
      sent: totalSent,
      total: data.length
    };
  }

  /**
   * Route to DynamoDB table
   */
  async toDynamoDB(data) {
    const dynamoClient = new DynamoDBClient({});
    const client = DynamoDBDocumentClient.from(dynamoClient);
    const tableName = this.config.tableName;
    const batchSize = this.config.batchSize || 25;

    if (!tableName) {
      throw new Error('DynamoDB tableName is required');
    }

    // DynamoDB BatchWrite limit is 25 items
    const batches = this.batchData(data, Math.min(batchSize, 25));
    let totalWritten = 0;

    for (const batch of batches) {
      const command = new BatchWriteCommand({
        RequestItems: {
          [tableName]: batch.map(item => ({
            PutRequest: { Item: item }
          }))
        }
      });

      const response = await client.send(command);
      const unprocessed = response.UnprocessedItems?.[tableName]?.length || 0;
      totalWritten += (batch.length - unprocessed);

      if (unprocessed > 0) {
        console.warn(`⚠️  ${unprocessed} items were not processed in DynamoDB batch`);
      }
    }

    return {
      target: 'dynamodb',
      tableName,
      written: totalWritten,
      total: data.length
    };
  }

  /**
   * Route to CloudWatch Logs
   */
  async toCloudWatch(data) {
    const client = new CloudWatchLogsClient({});

    if (!this.config.logGroupName || !this.config.logStreamName) {
      throw new Error('CloudWatch logGroupName and logStreamName are required');
    }

    // Ensure log stream exists
    try {
      await client.send(new CreateLogStreamCommand({
        logGroupName: this.config.logGroupName,
        logStreamName: this.config.logStreamName
      }));
    } catch (error) {
      // Ignore if stream already exists
      if (error.name !== 'ResourceAlreadyExistsException') {
        throw error;
      }
    }

    // CloudWatch has limits on batch size and rate
    const events = data.map((item, idx) => ({
      timestamp: Date.now() + idx, // Ensure unique timestamps
      message: JSON.stringify(item)
    }));

    // CloudWatch PutLogEvents can handle up to 1MB or 10,000 events
    const batches = this.batchData(events, 1000);

    for (const batch of batches) {
      await client.send(new PutLogEventsCommand({
        logGroupName: this.config.logGroupName,
        logStreamName: this.config.logStreamName,
        logEvents: batch
      }));
    }

    return {
      target: 'cloudwatch',
      logGroupName: this.config.logGroupName,
      logStreamName: this.config.logStreamName,
      logged: data.length
    };
  }

  /**
   * Route to Lambda function
   */
  async toLambda(data) {
    const client = new LambdaClient({});

    if (!this.config.functionName) {
      throw new Error('Lambda functionName is required');
    }

    const invocationType = this.config.invocationType || 'Event';
    let successCount = 0;

    // Invoke Lambda for each item (could be optimized with batching)
    const results = await Promise.allSettled(
      data.map(item =>
        client.send(new InvokeCommand({
          FunctionName: this.config.functionName,
          InvocationType: invocationType,
          Payload: JSON.stringify(item)
        }))
      )
    );

    successCount = results.filter(r => r.status === 'fulfilled').length;

    if (successCount < results.length) {
      console.warn(`⚠️  ${results.length - successCount} Lambda invocations failed`);
    }

    return {
      target: 'lambda',
      functionName: this.config.functionName,
      invocationType,
      invoked: successCount,
      total: data.length
    };
  }

  /**
   * Route to multiple targets
   */
  async toMultiple(data) {
    const targets = this.config.targets || [];

    if (!Array.isArray(targets) || targets.length === 0) {
      throw new Error('Multi target requires an array of target configurations');
    }

    console.log(`📤 Routing to ${targets.length} targets in parallel`);

    const results = await Promise.allSettled(
      targets.map(async (targetConfig) => {
        const router = new OutputRouter(targetConfig);
        return await router.route(data);
      })
    );

    const successful = results.filter(r => r.status === 'fulfilled');
    const failed = results.filter(r => r.status === 'rejected');

    if (failed.length > 0) {
      console.warn(`⚠️  ${failed.length} targets failed:`, failed.map(f => f.reason?.message));
    }

    return {
      target: 'multi',
      results: successful.map(r => r.value),
      successful: successful.length,
      failed: failed.length,
      total: targets.length
    };
  }

  /**
   * Split data into batches
   * @param {Array} data
   * @param {number} size
   * @returns {Array<Array>}
   */
  batchData(data, size) {
    const batches = [];
    for (let i = 0; i < data.length; i += size) {
      batches.push(data.slice(i, i + size));
    }
    return batches;
  }
}

/**
 * Route data to configured output (convenience function)
 * @param {Array|Object} data
 * @param {Object} outputConfig
 * @returns {Promise<Object>}
 */
export async function routeOutput(data, outputConfig) {
  const router = new OutputRouter(outputConfig);
  return await router.route(data);
}
