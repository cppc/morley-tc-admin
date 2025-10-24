import { CloudFormationClient } from '@aws-sdk/client-cloudformation';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { SQSClient } from '@aws-sdk/client-sqs';
import { SFNClient } from '@aws-sdk/client-sfn';
import { CloudWatchLogsClient } from '@aws-sdk/client-cloudwatch-logs';
import { S3Client } from '@aws-sdk/client-s3';

export class AwsServices {
  constructor(config) {
    this.config = config;
    this.clients = {};
    
    const clientConfig = {
      region: config.region,
      ...(config.profile && config.profile !== 'default' ? { profile: config.profile } : {})
    };

    // Initialize AWS clients
    this.clients.cloudformation = new CloudFormationClient(clientConfig);
    this.clients.dynamodb = new DynamoDBClient(clientConfig);
    this.clients.sqs = new SQSClient(clientConfig);
    this.clients.stepfunctions = new SFNClient(clientConfig);
    this.clients.cloudwatchlogs = new CloudWatchLogsClient(clientConfig);
    this.clients.s3 = new S3Client(clientConfig);
  }

  getClient(service) {
    if (!this.clients[service]) {
      throw new Error(`AWS client for service '${service}' not initialized`);
    }
    return this.clients[service];
  }

  get cloudformation() {
    return this.getClient('cloudformation');
  }

  get dynamodb() {
    return this.getClient('dynamodb');
  }

  get sqs() {
    return this.getClient('sqs');
  }

  get stepfunctions() {
    return this.getClient('stepfunctions');
  }

  get cloudwatchlogs() {
    return this.getClient('cloudwatchlogs');
  }

  get s3() {
    return this.getClient('s3');
  }

  // Update configuration and reinitialize clients
  updateConfig(newConfig) {
    this.config = { ...this.config, ...newConfig };
    
    const clientConfig = {
      region: this.config.region,
      ...(this.config.profile && this.config.profile !== 'default' ? { profile: this.config.profile } : {})
    };

    // Reinitialize all clients with new config
    Object.keys(this.clients).forEach(service => {
      switch (service) {
        case 'cloudformation':
          this.clients[service] = new CloudFormationClient(clientConfig);
          break;
        case 'dynamodb':
          this.clients[service] = new DynamoDBClient(clientConfig);
          break;
        case 'sqs':
          this.clients[service] = new SQSClient(clientConfig);
          break;
        case 'stepfunctions':
          this.clients[service] = new SFNClient(clientConfig);
          break;
        case 'cloudwatchlogs':
          this.clients[service] = new CloudWatchLogsClient(clientConfig);
          break;
        case 's3':
          this.clients[service] = new S3Client(clientConfig);
          break;
      }
    });
  }
}

export default AwsServices;