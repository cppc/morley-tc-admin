import {Construct} from "constructs";
import {Code, LayerVersion, Runtime} from "aws-cdk-lib/aws-lambda";
import * as path from "path";

/**
 * Represents a construct responsible for creating and managing an AWS Lambda Layer for patient data-related functionalities.
 * This class provisions a Lambda Layer with specified configurations such as runtime compatibility and source code path.
 */
class PatientDataLayer extends Construct {
  constructor(scope, id) {
    super(scope, id);
    this.layerVersion = new LayerVersion(this, `${id}-layer-version`, {
      code: Code.fromAsset(path.join(process.cwd(), 'lambda', 'layers-new', id)),
      layerVersionName: `${this.stackName}-${id}-layer`,
      compatibleRuntimes: [Runtime.NODEJS_LATEST],
    });
  }
}

export class PatientDataLayers extends Construct {
  layers = {};
  addLayer = (id) => {
    this.layers[id] = new PatientDataLayer(this, id);
  }
  getLayer = id => this.layers[id];
  getLayerVersion = id => this.getLayer(id).layerVersion;

  constructor(scope, id) {
    super(scope, id);
    // New factored layer architecture - eliminates duplication
    this.addLayer("core-utilities");      // Shared utilities (dateTimeUtils, audit-logger) 
    this.addLayer("data-services");       // Patient data & FHIR services (single source of truth)
    this.addLayer("database-layer");      // Database access & DynamoDB SDK
    this.addLayer("aws-services");        // AWS service integrations & API utilities
    this.addLayer("pdf-generation");      // PDF generation services
    this.addLayer("healthcare-data");     // Static healthcare data
  }
}

