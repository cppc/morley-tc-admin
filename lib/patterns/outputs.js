import {Construct} from "constructs";
import {CfnOutput, Stack} from "aws-cdk-lib";
import {StringParameter} from "aws-cdk-lib/aws-ssm";

export class Outputs extends Construct {
  constructor(scope, id, outputs) {
    super(scope, id);

    console.debug("Outputs:", JSON.stringify(outputs));

    // Get the stack name from the parent stack
    const stackName = Stack.of(this).stackName;

    outputs.forEach(([exportName, value]) => {
      // Add environment prefix to export names to avoid conflicts
      const prefixedExportName = `${stackName}-${exportName}`;
      console.debug("Export:", prefixedExportName, value);
      new CfnOutput(this, exportName, {value, exportName: prefixedExportName});

      // Also add environment prefix to parameter names to avoid conflicts
      const parameterName = `/${prefixedExportName.split('-').join('/')}`;
      // console.debug("Parameter:", parameterName, value);
      new StringParameter(
        this,
        `${exportName}-Parameter`,
        {
          parameterName,
          stringValue: value,
        }
      )
    })
  }
}
