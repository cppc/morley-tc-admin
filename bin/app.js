#!/usr/bin/env node
import { App } from 'aws-cdk-lib';
import { TcStack } from '../lib/stacks/tc-stack.js';
import { ConfigLoader } from '../lib/config/config-loader.js';

const env = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION
};

const app = new App();

// Get environment configuration from CDK context or default to 'dev'
const envName = app.node.tryGetContext('env_name') ?? process.env.TC_ENV ?? 'dev';
const projectName = 'morley-tc2';

// Validate configuration before creating stack
try {
  const configLoader = new ConfigLoader(envName);
  const config = configLoader.loadConfig();

  console.log(`✅ Configuration validation passed for environment: ${envName}`);

  // Create the TC stack
  new TcStack(app, `${projectName}-${envName}`, {
    env,
    projectName,
    projectEnv: envName,
    description: `ThoroughCare Patient Data Pipeline - ${envName} environment`
  });

  console.log(`🚀 TC Stack created for environment: ${envName}`);

} catch (error) {
  console.error(`❌ Configuration error for environment '${envName}': ${error.message}`);
  console.error('Please check your configuration files in config/environments/');
  console.error('Available commands:');
  console.error('  cdk deploy --context env_name=dev');
  console.error('  cdk deploy --context env_name=test');
  console.error('  cdk deploy --context env_name=prod');
  process.exit(1);
}
