import {Construct} from "constructs";
import {Bucket, BucketEncryption} from "aws-cdk-lib/aws-s3";
import {Duration} from "aws-cdk-lib";

export class ReportsBucket extends Construct {
  constructor(scope, id, props = {}) {
    super(scope, id);

    /**
     * S3 Bucket for storing generated PDF reports
     */
    this.bucket = new Bucket(this, 'ReportsBucket', {
      bucketName: `${props.prefix}-reports`,
      encryption: BucketEncryption.S3_MANAGED,
      versioned: true,
      lifecycleRules: [
        {
          id: 'ReportCleanup',
          enabled: true,
          expiration: Duration.days(365), // Keep reports for 1 year
          noncurrentVersionExpiration: Duration.days(30)
        }
      ]
    });
  }

  grantAccess(lambdaFunction) {
    this.bucket.grantReadWrite(lambdaFunction);
  }
}