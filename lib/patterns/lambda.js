import {Construct} from "constructs";
import {Effect, ManagedPolicy, PolicyDocument, PolicyStatement, Role, ServicePrincipal} from "aws-cdk-lib/aws-iam";
import {Architecture, Code, Function, InlineCode, LayerVersion, Runtime} from "aws-cdk-lib/aws-lambda";
import {Arn, Duration, Stack} from "aws-cdk-lib";
import {resolve} from "path";

export class ApiLambdaCodeResolver {
  constructor(props) {}
  codeAsset(type, name) {}
  handlerProp(type, arg) {}
}

export class FilesystemLambdaCodeResolver extends ApiLambdaCodeResolver {
  constructor(props) {
    super(props);
    this.codeBase = props.codeBase;
  }
  resolveCodeDir(type, name) {
    return resolve(this.codeBase, "lambda", type, name)
  }
  resolveHandler(type, name) {
    return 'lambdaHandler'
  }
  resolveHandlerFile(type, name) {
    return 'app'
  }
  handlerProp(type, arg) {
    return `${this.resolveHandlerFile(type, arg)}.${this.resolveHandler(this, arg)}`
  }
  codeAsset(type, name) {
    return Code.fromAsset(this.resolveCodeDir(type, name))
  }
}

export class SingleDirectoryCodeResolver extends FilesystemLambdaCodeResolver {
  constructor(props) {
    super(props);
    this.dir =props.dir;
  }
  resolveCodeDir(type, name) {
    return super.resolveCodeDir(type, (type === "functions") ? `${this.dir}` : name);
  }
  resolveHandlerFile(type, name) {
    return name;
  }
}

export class InlineLambdaCodeResolver extends ApiLambdaCodeResolver {
  constructor(props) {
    super(props);
    this.code = props.code;
  }
}

export class ApiLambdaStrategy {

  constructor({codeResolver, stackName, cognitoPoolId, cognitoClientId}) {
    this.timeout = Duration.minutes(5);
    this.memorySize = 1048;
    this.architecture = Architecture.X86_64;
    this.runtime = Runtime.NODEJS_LATEST;
    this.stackName = stackName;
    this.layers = [];
    this.functions = [];
    this.codeResolver = codeResolver;
    this.environment = {
      DYNAMO_TABLE_PREFIX: stackName,
      PARAMETER_PREFIX: stackName,
      ...(cognitoPoolId ? {COGNITO_POOL_ID: cognitoPoolId} : {}),
      ...(cognitoClientId ? {COGNITO_CLIENT_ID: cognitoClientId} : {}),
    }
  }

  resolveCodeDir(type, name) {
    return this.codeResolver.resolveCodeDir(type, name)
  }

  resolveHandler(type, name) {
    return  (type === 'inline') ? 'index.handler' : `app.lambdaHandler`
  }

  codeAsset(type, name) {
    if (type === 'inline') {
      return new InlineCode(name)
    }
    const code_dir = this.resolveCodeDir(type, name);
    return Code.fromAsset(code_dir);
  }

  props(type, arg) {
    return {
      runtime: this.runtime,
      timeout: this.timeout,
      memorySize: this.memorySize,
      architecture: this.architecture,
      code: this.codeResolver.codeAsset(type, arg),
      environment: this.environment,
      handler: this.codeResolver.handlerProp(type, arg),
      layers: this.layers.map(l => l.layerVersion),
    }
  }

  addLayer(name, layer) {
    this.layers.push(layer);
  }

  getLayer(name) {
    return this.layers[name].layerVersion;
  }

  getLayerRef(name) {
    return this.getLayer(name).layerVersionArn;
  }

  getFunction(name) {
    return this.functions[name].function;
  }

  addFunction(name, func) {
    this.functions.push(func)
  }
}

export class ApiSingleDirStrategy extends ApiLambdaStrategy {
  constructor(props) {
    super({
      ...props,
      codeResolver: new SingleDirectoryCodeResolver(props),
    });
  }

  resolveCodeDir(type, name) {
    return super.resolveCodeDir(type, (type === "functions") ? `${this.dir}` : name);
  }

  resolveHandler(type, name) {
    return (type === 'inline') ? super.resolveHandler(type, name) : `${name}.lambdaHandler`;
  }
}

export class ApiLambda extends Construct {
  constructor(scope, id, props) {
    super(scope, id);
  }
}

export class ApiLayer extends ApiLambda {
  constructor(scope, id, props) {
    super(scope, id, props);
    if (props.layerVersionArn) {
      this.layerVersion = LayerVersion.fromLayerVersionArn(this,
        `${id}-layer-version-ref`,
        props.layerVersionArn);
    } else {
      this.layerVersion = new LayerVersion(this, `${id}-layer-version`, {
        code: props.strategy.codeAsset("layers", id),
        layerVersionName: `${props.strategy.stackName}-${id}-layer`,
        compatibleRuntimes: [props.strategy.runtime],
        compatibleArchitectures: [props.strategy.architecture],
      });
    }
  }
}

export function makeArn(scope, service, resource, resourceName) {
  const stack = Stack.of(scope);
  return Arn.format({
    // partition: 'aws',
    // account: '687089335610',
    // region: 'us-east-1',
    service,
    resource,
    resourceName,
  }, stack);
}

const managedPolicies = [
  ["arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole", "VPC-policy"],
  ["arn:aws:iam::aws:policy/AmazonSESFullAccess", "SES-policy"],
  ["arn:aws:iam::aws:policy/AmazonCognitoPowerUser", "Cognito-policy"]
]

export class ApiFunction extends ApiLambda {
  constructor(scope, id, props) {
    super(scope, id, props);
    const {strategy, functionName} = props;
    const funcProps = strategy.props("functions", functionName);
    // console.debug("!!!!!!!!!!!!!!", funcProps);
    this.function = new Function(this, id, {
      ...funcProps,
      initialPolicy: makeTablePolicy(scope)
    });
    managedPolicies.forEach(([p, n]) =>
      this.function.role.addManagedPolicy(ManagedPolicy.fromManagedPolicyArn(this, n, p)));
    strategy.addFunction(id, this);
  }
}

// const inlineFunction = new InlineFunction(this, 'TestInline', {
//   strategy,
//   code: "exports.handler = async event => {" +
//     "const {errorCodes} = await import('/opt/lib/api/index.mjs');" +
//     "console.log(event, errorCodes);}"
// })

export class InlineFunction extends ApiLambda {
  constructor(scope, id, props) {
    super(scope, id, props);
    const {strategy, code} = props;
    const funcProps = strategy.props("inline", code);
    // console.debug("!!!!!!!!!!!!!!", funcProps);
    this.function = new Function(this, id, {
      ...funcProps,
      initialPolicy: makeTablePolicy(scope)
    });
    managedPolicies.forEach(([p, n]) =>
      this.function.role.addManagedPolicy(ManagedPolicy.fromManagedPolicyArn(this, n, p)));
  }
}

// TODO Make this use the table access grant functions.
function makeTablePolicy(scope) {
  return [
    new PolicyStatement({
      effect: Effect.ALLOW,
      actions: [
        "dynamodb:DeleteItem",
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:Scan",
        "dynamodb:Query",
        "dynamodb:UpdateItem",
        "dynamodb:ListTables",
        "dynamodb:CreateTable",
        "dynamodb:DescribeTable",
        "dynamodb:DeleteTable",
      ],
      resources: [
        `${makeArn(scope, 'dynamodb', 'table', '*')}`
      ]
    })
  ]
}

export class ApiFunctionRole extends Construct {
  constructor(scope, id, props) {
    const stack = Stack.of(scope);
    super(scope, id);
    this.role = new Role(this, `${id}-execution-role`, {
      ...props,
      roleName: `${stack.stackName}-${id}-layer`,
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
      description: 'Assumable role for Lambda access to VPC and Dynamo',
      inlinePolicies: {
        allowCloudWatch: new PolicyDocument({
          statements: [
            new PolicyStatement({
              effect: Effect.ALLOW,
              actions: [
                "logs:CreateLogGroup",
                "logs:CreateLogStream",
                "logs:PutLogEvents"
              ],
              resources: ["*"]
            })
          ]
        }),
        allowDynamoDB: new PolicyDocument({
          statements: [
            new PolicyStatement({
              effect: Effect.ALLOW,
              actions: [
                "dynamodb:DeleteItem",
                "dynamodb:GetItem",
                "dynamodb:PutItem",
                "dynamodb:Scan",
                "dynamodb:Query",
                "dynamodb:UpdateItem",
                "dynamodb:ListTables",
                "dynamodb:CreateTable",
                "dynamodb:DescribeTable",
                "dynamodb:DeleteTable",
              ],
              resources: [
                `arn:${stack.partition}:dynamodb:${stack.region}:${stack.account}:table/${stack.stackName}-*`
              ]
            })
          ]
        })
      }
    });
  }
}
