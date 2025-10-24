import { Construct } from 'constructs';
import { 
  Instance, 
  InstanceType, 
  InstanceClass, 
  InstanceSize, 
  MachineImage,
  SecurityGroup,
  Port,
  Peer,
  Vpc,
  UserData
} from 'aws-cdk-lib/aws-ec2';
import { Role, ServicePrincipal, ManagedPolicy } from 'aws-cdk-lib/aws-iam';
import { CfnOutput } from 'aws-cdk-lib';

export class ClassifierInstance extends Construct {
  constructor(scope, id, props = {}) {
    super(scope, id);
    
    const { prefix, amiId, keyName } = props;
    
    // Use default VPC - much simpler and Lambda functions can access it directly
    const vpc = Vpc.fromLookup(this, 'DefaultVpc', {
      isDefault: true
    });
    
    // Create security group for classifier instance in default VPC
    const classifierSG = new SecurityGroup(this, 'ClassifierSecurityGroup', {
      vpc,
      description: 'Security group for ML classifier instance',
      securityGroupName: `${prefix}-classifier-sg`
    });
    
    // Allow port 5000 from anywhere (Lambda functions will access this)
    classifierSG.addIngressRule(
      Peer.anyIpv4(),
      Port.tcp(5000),
      'Allow access to ML classifier API on port 5000'
    );
    
    // Optional: Allow SSH access from your IP for maintenance
    // classifierSG.addIngressRule(
    //   Peer.ipv4('YOUR_IP/32'),
    //   Port.tcp(22),
    //   'SSH access for maintenance'
    // );
    
    // Create IAM role for EC2 instance
    const instanceRole = new Role(this, 'ClassifierInstanceRole', {
      assumedBy: new ServicePrincipal('ec2.amazonaws.com'),
      roleName: `${prefix}-classifier-role`,
      managedPolicies: [
        ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore')
      ]
    });
    
    // Create user data script to start Flask app automatically
    const userData = UserData.forLinux();
    userData.addCommands(
      '#!/bin/bash',
      'exec > >(tee /var/log/user-data.log) 2>&1',
      'echo "Starting user data script at $(date)"',
      'echo "Current user: $(whoami)"',
      'echo "Current working directory: $(pwd)"',
      'echo "Checking if /home/ec2-user/server exists..."',
      'if [ -d "/home/ec2-user/server" ]; then',
      '  echo "Directory /home/ec2-user/server found"',
      '  cd /home/ec2-user/server',
      '  echo "Contents of server directory:"',
      '  ls -la',
      '  if [ -d "env" ]; then',
      '    echo "Virtual environment found, activating..."',
      '    source env/bin/activate',
      '    echo "Python path: $(which python)"',
      '    echo "Flask installed: $(pip show flask || echo not found)"',
      '    if [ -f "app.py" ]; then',
      '      echo "app.py found, starting Flask..."',
      '      export FLASK_APP=app.py',
      '      export FLASK_DEBUG=1',
      '      nohup flask run --host=0.0.0.0 --port=5000 > flask.log 2>&1 &',
      '      echo "Flask started with PID: $!"',
      '      sleep 5',
      '      echo "Checking if Flask is running on port 5000..."',
      '      netstat -tuln | grep :5000 || echo "Port 5000 not listening"',
      '    else',
      '      echo "ERROR: app.py not found in $(pwd)"',
      '    fi',
      '  else',
      '    echo "ERROR: Virtual environment not found at $(pwd)/env"',
      '  fi',
      'else',
      '  echo "ERROR: Directory /home/ec2-user/server not found"',
      '  echo "Contents of /home/ec2-user:"',
      '  ls -la /home/ec2-user/ || echo "ec2-user home not accessible"',
      'fi',
      'echo "User data script completed at $(date)"'
    );
    
    // Create EC2 instance in default VPC public subnet (accessible from Lambda)
    this.instance = new Instance(this, 'ClassifierInstance', {
      vpc,
      // Use default subnet selection (public subnets in default VPC)
      instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MICRO),
      machineImage: MachineImage.genericLinux({
        'us-east-1': amiId
      }),
      keyName,
      securityGroup: classifierSG,
      role: instanceRole,
      userData,
      instanceName: `${prefix}-classifier`
    });
    
    this.securityGroup = classifierSG;
    this.instanceId = this.instance.instanceId;
    this.privateIpAddress = this.instance.instancePrivateIp;
    this.publicIpAddress = this.instance.instancePublicIp;
    
    // Output the instance details
    new CfnOutput(this, 'ClassifierInstanceId', {
      value: this.instanceId,
      description: 'EC2 Instance ID for ML Classifier'
    });
    
    new CfnOutput(this, 'ClassifierPrivateIP', {
      value: this.privateIpAddress,
      description: 'Private IP address of ML Classifier instance'
    });
    
    new CfnOutput(this, 'ClassifierPublicIP', {
      value: this.publicIpAddress,
      description: 'Public IP address of ML Classifier instance'
    });
  }
  
  /**
   * Allow access from Lambda function to port 5000
   * Note: Port 5000 is already open to all IPs in security group,
   * so Lambda functions can access it directly
   */
  allowAccessFrom(lambdaFunction) {
    // No additional rules needed since port 5000 is already open
    console.log(`Classifier instance accessible from Lambda ${lambdaFunction.functionName} on port 5000`);
  }
  
  /**
   * Get the classifier API URL for Lambda environment variables
   * Using public IP since Lambda functions access it externally
   */
  getApiUrl() {
    return `http://${this.publicIpAddress}:5000/sepsis`;
  }
}