import { 
  DescribeStacksCommand, 
  CreateStackCommand, 
  DeleteStackCommand,
  DescribeStackEventsCommand,
  DescribeStackResourcesCommand,
  ListStacksCommand
} from '@aws-sdk/client-cloudformation';
import { spawn } from 'child_process';
import { resolve } from 'path';
import chalk from 'chalk';
import ora from 'ora';

export class StackCommands {
  constructor(awsServices, config) {
    this.aws = awsServices;
    this.config = config;
  }

  async deploy(options = {}) {
    const { noApproval = false, context = {} } = options;
    const env = this.config.getCurrentEnvironment();
    
    console.log(chalk.blue(`🚀 Deploying TC stack for ${env.env} environment`));
    console.log(`   Project: ${env.project}`);
    console.log(`   Stack: ${env.stackName}`);
    console.log(`   Region: ${env.region}`);
    
    const spinner = ora('Deploying stack...').start();
    
    try {
      // Use the existing CDK deployment script but with Node.js execution
      const cdkArgs = [
        'deploy',
        '-c', `project_name=${env.project}`,
        '-c', `env_name=${env.env}`,
        ...(noApproval ? ['--require-approval', 'never'] : [])
      ];

      // Add any additional context
      Object.entries(context).forEach(([key, value]) => {
        cdkArgs.push('-c', `${key}=${value}`);
      });

      const result = await this._runCdkCommand(cdkArgs);
      
      if (result.success) {
        spinner.succeed(chalk.green('✅ Stack deployed successfully'));
        
        // Get stack outputs after deployment
        const outputs = await this.outputs();
        if (outputs && Object.keys(outputs).length > 0) {
          console.log(chalk.blue('📋 Stack Outputs:'));
          Object.entries(outputs).forEach(([key, value]) => {
            console.log(`   ${key}: ${value}`);
          });
        }
        
        return { success: true, outputs };
      } else {
        spinner.fail(chalk.red('❌ Stack deployment failed'));
        console.error(result.error);
        return { success: false, error: result.error };
      }
    } catch (error) {
      spinner.fail(chalk.red('❌ Stack deployment failed'));
      console.error(error.message);
      return { success: false, error: error.message };
    }
  }

  async destroy(options = {}) {
    const { force = false } = options;
    const env = this.config.getCurrentEnvironment();
    
    if (!force) {
      console.log(chalk.yellow(`⚠️  WARNING: This will destroy the entire TC stack for ${env.env}`));
      console.log(`   Stack: ${env.stackName}`);
      console.log(`   This action cannot be undone!`);
      console.log('');
      console.log('   Use --force flag to confirm destruction.');
      return { success: false, error: 'Confirmation required' };
    }
    
    console.log(chalk.red(`🔥 Destroying TC stack: ${env.stackName}`));
    
    const spinner = ora('Destroying stack...').start();
    
    try {
      const cdkArgs = [
        'destroy',
        '-c', `project_name=${env.project}`,
        '-c', `env_name=${env.env}`,
        '--force'
      ];

      const result = await this._runCdkCommand(cdkArgs);
      
      if (result.success) {
        spinner.succeed(chalk.green('✅ Stack destroyed successfully'));
        return { success: true };
      } else {
        spinner.fail(chalk.red('❌ Stack destruction failed'));
        console.error(result.error);
        return { success: false, error: result.error };
      }
    } catch (error) {
      spinner.fail(chalk.red('❌ Stack destruction failed'));
      console.error(error.message);
      return { success: false, error: error.message };
    }
  }

  async status() {
    const env = this.config.getCurrentEnvironment();
    
    console.log(chalk.blue(`📊 Stack Status: ${env.stackName}`));
    
    try {
      const response = await this.aws.cloudformation.send(
        new DescribeStacksCommand({
          StackName: env.stackName
        })
      );
      
      const stack = response.Stacks[0];
      if (stack) {
        console.log(`   Status: ${this._formatStatus(stack.StackStatus)}`);
        console.log(`   Created: ${stack.CreationTime}`);
        if (stack.LastUpdatedTime) {
          console.log(`   Updated: ${stack.LastUpdatedTime}`);
        }
        console.log(`   Description: ${stack.Description || 'N/A'}`);
        
        // Show tags if any
        if (stack.Tags && stack.Tags.length > 0) {
          console.log('   Tags:');
          stack.Tags.forEach(tag => {
            console.log(`     ${tag.Key}: ${tag.Value}`);
          });
        }

        // Show parameters if any
        if (stack.Parameters && stack.Parameters.length > 0) {
          console.log('   Parameters:');
          stack.Parameters.forEach(param => {
            console.log(`     ${param.ParameterKey}: ${param.ParameterValue}`);
          });
        }
        
        return { success: true, stack };
      } else {
        console.log(chalk.red('   Stack not found'));
        return { success: false, error: 'Stack not found' };
      }
    } catch (error) {
      if (error.name === 'ValidationError' && error.message.includes('does not exist')) {
        console.log(chalk.red('   Stack does not exist'));
        return { success: false, error: 'Stack does not exist' };
      }
      console.error(chalk.red(`   Error: ${error.message}`));
      return { success: false, error: error.message };
    }
  }

  async outputs() {
    const env = this.config.getCurrentEnvironment();
    
    try {
      const response = await this.aws.cloudformation.send(
        new DescribeStacksCommand({
          StackName: env.stackName
        })
      );
      
      const stack = response.Stacks[0];
      if (stack && stack.Outputs) {
        const outputs = {};
        stack.Outputs.forEach(output => {
          outputs[output.OutputKey] = output.OutputValue;
        });
        return outputs;
      }
      return {};
    } catch (error) {
      console.error(chalk.red(`Error getting stack outputs: ${error.message}`));
      return {};
    }
  }

  async events(options = {}) {
    const { limit = 20 } = options;
    const env = this.config.getCurrentEnvironment();
    
    console.log(chalk.blue(`📜 Recent Stack Events: ${env.stackName}`));
    
    try {
      const response = await this.aws.cloudformation.send(
        new DescribeStackEventsCommand({
          StackName: env.stackName
        })
      );
      
      const events = response.StackEvents.slice(0, limit);
      
      console.log('');
      events.forEach(event => {
        const status = this._formatStatus(event.ResourceStatus);
        const timestamp = event.Timestamp.toLocaleString();
        console.log(`${timestamp} - ${event.LogicalResourceId}`);
        console.log(`   ${status} ${event.ResourceStatusReason || ''}`);
        console.log('');
      });
      
      return { success: true, events };
    } catch (error) {
      console.error(chalk.red(`Error getting stack events: ${error.message}`));
      return { success: false, error: error.message };
    }
  }

  async resources() {
    const env = this.config.getCurrentEnvironment();
    
    console.log(chalk.blue(`🏗️  Stack Resources: ${env.stackName}`));
    
    try {
      const response = await this.aws.cloudformation.send(
        new DescribeStackResourcesCommand({
          StackName: env.stackName
        })
      );
      
      console.log('');
      response.StackResources.forEach(resource => {
        const status = this._formatStatus(resource.ResourceStatus);
        console.log(`${resource.LogicalResourceId} (${resource.ResourceType})`);
        console.log(`   Physical ID: ${resource.PhysicalResourceId}`);
        console.log(`   Status: ${status}`);
        console.log('');
      });
      
      return { success: true, resources: response.StackResources };
    } catch (error) {
      console.error(chalk.red(`Error getting stack resources: ${error.message}`));
      return { success: false, error: error.message };
    }
  }

  async list() {
    console.log(chalk.blue('📋 Available Stacks'));
    
    try {
      const response = await this.aws.cloudformation.send(
        new ListStacksCommand({
          StackStatusFilter: [
            'CREATE_COMPLETE',
            'UPDATE_COMPLETE',
            'ROLLBACK_COMPLETE',
            'UPDATE_ROLLBACK_COMPLETE'
          ]
        })
      );
      
      console.log('');
      response.StackSummaries.forEach(stack => {
        const status = this._formatStatus(stack.StackStatus);
        const isCurrentStack = stack.StackName === this.config.getCurrentEnvironment().stackName;
        const prefix = isCurrentStack ? chalk.green('→') : ' ';
        
        console.log(`${prefix} ${stack.StackName}`);
        console.log(`   Status: ${status}`);
        console.log(`   Created: ${stack.CreationTime.toLocaleString()}`);
        console.log('');
      });
      
      return { success: true, stacks: response.StackSummaries };
    } catch (error) {
      console.error(chalk.red(`Error listing stacks: ${error.message}`));
      return { success: false, error: error.message };
    }
  }

  async _runCdkCommand(args) {
    return new Promise((resolve, reject) => {
      // Find the infra directory relative to current location
      const infraDir = this._findInfraDirectory();
      
      if (!infraDir) {
        return reject(new Error('Could not find CDK infra directory'));
      }

      const cdk = spawn('cdk', args, {
        cwd: infraDir,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env }
      });

      let stdout = '';
      let stderr = '';

      cdk.stdout.on('data', (data) => {
        stdout += data.toString();
        // Show real-time output
        process.stdout.write(data);
      });

      cdk.stderr.on('data', (data) => {
        stderr += data.toString();
        process.stderr.write(data);
      });

      cdk.on('close', (code) => {
        if (code === 0) {
          resolve({ success: true, stdout, stderr });
        } else {
          resolve({ success: false, error: stderr || `CDK command failed with code ${code}`, stdout, stderr });
        }
      });

      cdk.on('error', (error) => {
        reject(error);
      });
    });
  }

  _findInfraDirectory() {
    // Try to find the infra directory
    // This should be called from the project root or a subdirectory
    const possiblePaths = [
      './infra',
      '../infra',
      '../../infra',
      process.cwd() + '/infra'
    ];

    for (const path of possiblePaths) {
      try {
        const resolvedPath = resolve(path);
        // Check if cdk.json exists
        require('fs').accessSync(resolve(resolvedPath, 'cdk.json'));
        return resolvedPath;
      } catch (error) {
        // Continue to next path
      }
    }

    return null;
  }

  _formatStatus(status) {
    const statusColors = {
      CREATE_COMPLETE: chalk.green,
      UPDATE_COMPLETE: chalk.green,
      DELETE_COMPLETE: chalk.green,
      CREATE_IN_PROGRESS: chalk.yellow,
      UPDATE_IN_PROGRESS: chalk.yellow,
      DELETE_IN_PROGRESS: chalk.yellow,
      CREATE_FAILED: chalk.red,
      UPDATE_FAILED: chalk.red,
      DELETE_FAILED: chalk.red,
      ROLLBACK_IN_PROGRESS: chalk.red,
      ROLLBACK_COMPLETE: chalk.red,
      ROLLBACK_FAILED: chalk.red
    };

    const colorFn = statusColors[status] || chalk.gray;
    return colorFn(status);
  }
}

export default StackCommands;