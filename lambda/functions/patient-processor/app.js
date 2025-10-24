import * as pd from './patient-data.js';
import {fromObservationResource} from './patient-data.js';
import {callClassifier} from '/opt/lib/api/assessments/callClassifier.mjs';
import {SendMessageCommand, SQSClient} from "@aws-sdk/client-sqs"
import {ulid} from "ulid";
import _ from "lodash";
import {GetSecretValueCommand, SecretsManagerClient} from "@aws-sdk/client-secrets-manager";
import {getCodeBase, getInterpCodes, getPanels, initializeServices, SYSTEM_MAP} from "./codes.js";
import {isNewerThan, compareTimestamps} from '/opt/nodejs/lib/utils/dateTimeUtils.js';
import {logPatientUpdateReceived, logPatientUpdateQueued, logAssessmentRequestReceived, logAssessmentQueuedForReporting, logClassifierCallStarted, logClassifierResult} from '/opt/nodejs/lib/audit-logger.js';

const smClient = new SecretsManagerClient({});

let THOROUGHCARE_API_URL;

const {SECRET_ID} = process.env;

const fetchUrlParameter = async () => {
  if (!THOROUGHCARE_API_URL) {
    try {
      const command = new GetSecretValueCommand({SecretId: SECRET_ID})
      const response = await smClient.send(command);
      if (response.SecretString) {
        const credentials = JSON.parse(response.SecretString);
        THOROUGHCARE_API_URL = credentials.url;
      }
    } catch (error) {
      if (error.name === 'ResourceNotFoundException') {
        return null; // Secret doesn't exist yet
      }
      throw error;
    }
  }
  return THOROUGHCARE_API_URL;
}

export const authorizer = async (event) => {
  console.debug("Start authorizer ----------------", event);
  return await pd.authorizer()
}

export const resourceRetriever = async ({token, resourceType, options}) => {
  console.debug("Start retriever ----------------", resourceType, options);
  const url = THOROUGHCARE_API_URL ?? await fetchUrlParameter();
  const results = await pd.resourceRetriever(
    url,
    resourceType,
    token,
    options,
  );
  return results.map(r => ({
    meta: {
      location: r.fullUrl,
    },
    ...r.resource,
  }))
}

const sendQueueMessage = async (QueueUrl, MessageAttributes, MessageBody) => {
  try {
    const client = new SQSClient({});
    const input = {
      MessageAttributes,
      MessageBody,
      QueueUrl
    };
    const response = await client.send(new SendMessageCommand(input));
    return response.MessageId;
  } catch (e) {
    console.error(`Error sending queue message: ${e.message}: ${e.stack} on ${QueueUrl}`);
    return null;
  }
};

const toPatientRecord = async (patient, observations) => {
  const cb = await getCodeBase(observations.map(fromObservationResource), patient);
  // console.debug("CodeBase:", cb);
  const pr = pd.fromPatientResource(patient, observations);
  // console.debug("Patient record from resource:", pr);

  const fromObs = pr.observations.map(observation => {
    const obsCode = cb[`${SYSTEM_MAP[observation.system]}#${observation.code}`];
    // console.debug("Observation:", observation);
    const obsClone = JSON.parse(JSON.stringify(observation));
    // console.debug("Observation clone:", obsClone);
    if (obsCode) {
      const {display, code, high, low, system, type, units, assessmentKey} = obsCode;
      return {
        display, code, high, low, system, type, units, assessmentKey,
        ...obsClone,
      }
    }
  });
  // console.debug("Mapped observations:", fromObs);
  pr.observations = fromObs;
  return pr;
}

const processPatientUpdate = async (updateEvent) => {
  const {
    eventType,
    patientId,
    patient,
    observations = [],
    source,
    timestamp,
    organizationId,
    organizationName,
    syncType
  } = updateEvent;

  // Audit log: Patient update received
  await logPatientUpdateReceived(updateEvent);

  console.log('🔄 Processing patient update:', {
    eventType,
    patientId,
    observationCount: observations.length,
    source: source || 'unknown',
    organizationId,
    // event: updateEvent
  });
  // console.log("JSON:", JSON.stringify(updateEvent));

  let currentPatientRecord = await pd.patientRecord(organizationId, patientId);
  let result = null;
  const patientUpdate = await toPatientRecord(patient, observations);

  console.debug("Patient record:", currentPatientRecord);

  let newObservations;
  let allObservations;

  if (currentPatientRecord) {
    // Sort observations by timestamp descending and filter out old ones
    const lastUpdateTime = currentPatientRecord.updatedAt;

    newObservations = patientUpdate.observations
      .filter(obs => (
        !currentPatientRecord.observations.find(o => o.id === obs.id)
        && !lastUpdateTime || isNewerThan(obs.timestamp, lastUpdateTime)));

    allObservations = newObservations.concat(currentPatientRecord.observations);
  } else {
    newObservations = patientUpdate.observations;
    allObservations = patientUpdate.observations;
  }

  console.debug("New observations:", newObservations);
  console.debug("All observations:", allObservations);

  const sortedObservations = allObservations
    .sort((a, b) => -compareTimestamps(a.timestamp, b.timestamp)); // Negative for descending
  console.debug("Sorted observations:", sortedObservations);

  // Keep only latest observation for each code
  const latestObservations = sortedObservations.reduce((acc, curr) => {
    const key = `${curr.system}#${curr.code}`;
    if (!acc[key]) {
      acc[key] = curr;
    }
    return acc;
  }, {});

  if (newObservations.length > 0) {
    console.debug("❌ Observations", observations);
    console.debug("Create new patient record:", patient, latestObservations);
    patientUpdate.observations = Object.values(latestObservations);
    currentPatientRecord = await pd.createPatientRecord(patientUpdate);
    console.debug("Created patient record:", currentPatientRecord);

    // Enhance the assessment request with organization information from the original update event
    const assessmentRequest = {
      ...currentPatientRecord,
      organizationInfo: updateEvent.organizationInfo || {
        id: organizationId,
        name: updateEvent.organizationName || getOrganizationName(organizationId)
      }
    };

    console.debug("Assessment request:", JSON.stringify(assessmentRequest));

    const qResponse = await sendQueueMessage(
      process.env.ASSESSMENT_QUEUE_URL,
      {},
      JSON.stringify(assessmentRequest)
    )

    // Audit log: Patient update queued for assessment
    if (qResponse) {
      await logPatientUpdateQueued(
        patientId,
        organizationId,
        process.env.ASSESSMENT_QUEUE_URL,
        qResponse
      );
    }

    console.debug("Assessment queued:", JSON.stringify(qResponse));
  }
  return currentPatientRecord;
}

const processBatch = async (records, context, cb) => {
  const processingStartTime = Date.now();
  const results = {
    processed: 0,
    failed: 0,
    records: [],
    errors: []
  };

  console.log(`📬 Processing ${records.length} SQS records`);

  for (const record of records) {
    try {
      const messageBody = JSON.parse(record.body);
      console.log('📝 Processing SQS message:', {
        messageId: record.messageId,
        patientId: messageBody.patientId,
        eventType: messageBody.eventType,
        hasPatient: !!messageBody.patient,
        observationCount: messageBody.observations?.length || 0
      });

      const result = await cb(messageBody);

      results.processed++;
      results.records.push({
        messageId: record.messageId,
        patientId: messageBody.patientId,
        status: 'success',
        recordId: result?.recordId
      });

    } catch (error) {
      console.error('❌ Failed to process SQS record:', record.messageId, error);
      results.failed++;
      results.errors.push({
        messageId: record.messageId,
        error: error.message,
        stack: error.stack
      });
    }
  }

  const processingTime = Date.now() - processingStartTime;
  console.log('✅ SQS batch processing complete:', {
    ...results,
    processingTimeMs: processingTime
  });

  return {
    statusCode: results.failed > 0 ? 207 : 200, // 207 = Multi-Status
    batchItemFailures: results.errors.map(e => ({itemIdentifier: e.messageId})),
    summary: {
      total: records.length,
      processed: results.processed,
      failed: results.failed,
      processingTimeMs: processingTime
    }
  }
}

export const patientProcessor = async (event, context) => {
  console.log('🏥 Patient Record Processor started', {
    requestId: context.awsRequestId,
    eventSource: event.Records ? 'SQS' : event.source || 'Direct',
    recordCount: event.Records?.length || 1
  });
  initializeServices();
  try {
    return await processBatch(event.Records, context, processPatientUpdate);
  } catch (error) {
    console.error('❌ Patient record processor failed:', error);
    throw error;
  }
}

export const resourceLogger = async (event) => {
  const response = await pd.resourceLogger(event.resources);
  console.debug(response);
  return response;
}

export const eventLogger = async (event, context) => {
  console.debug("Start lambda ----------------", event);
  console.log('🏥 Patient Record Processor started', {
    requestId: context.awsRequestId,
    eventSource: event.Records ? 'SQS' : event.source || 'Direct',
    recordCount: event.Records?.length || 1
  });
  return {statusCode: 200};
}


const getAssessments = (pr, codeBase) => {
  console.debug("Get assessments:", pr);
  const assess = pr.observations.filter(o => Boolean(codeBase[`${SYSTEM_MAP[o.system]}#${o.code}`].assessmentKey));

  console.debug("Processing assessments:", assess);
  return assess.reduce((all, a) => {
    console.debug("assess:", all, a);
    const aKey = codeBase[`${SYSTEM_MAP[a.system]}#${a.code}`].assessmentKey;
    if (Boolean(aKey) && (!all[aKey] || (a.timestamp > all[aKey].timestamp))) {
      all[aKey] = a;
    }
    return all;
  }, {});
}

const processAssessment = async (pr) => {
  // Audit log: Assessment request received
  await logAssessmentRequestReceived(pr);

  console.debug("Process Assessment:", pr);

  const codeBase = await getCodeBase(pr.observations, pr.patient);
  console.debug("Code base:", codeBase);

  const assess = getAssessments(pr, codeBase);
  console.debug("assessments:", assess);

  const {panels, codeMap} = await getPanels(codeBase);
  console.debug("Code panels:", panels, codeMap);

  const panelData = pr.observations.reduce((res, o) => {
    const codeKey = `${SYSTEM_MAP[o.system]}#${o.code}`;

    if (res.groups[codeMap[codeKey]]) {
      res.groups[codeMap[codeKey]].push(o);
    } else {
      res.groups[codeMap[codeKey]] = [o];
      res.panels[codeMap[codeKey]] = panels[codeMap[codeKey]];
    }
    return res;
  }, {
    panels: {
      'vital-signs': {
        display: 'Vital Signs',
      },
      'laboratory': {
        display: 'Laboratory Results',
      },
    },
    groups: {
      'vital-signs': [],
      'laboratory': [],
    }
  });

  console.debug("Panel data:", panelData);

  const mapValue = (o) => ((o.code === 'body_temperature' && o.units === 'F') ? ((Number(o.value) - 32) * (5/9)) : o.value);

  const vals = Object.entries(assess).map(([k, o]) => ({key: k, value: mapValue(o)}));

  // const debugData = [
  //   {key: "Heart", value: 108},
  //   {key: "SBP", value: 141,},
  //   {key: "DBP", value: 95},
  //   {key: "Glucose", value: 98},
  //   {key: "WBC", value: 10.17},
  //   {key: "Sodium", value: 140},
  //   {key: "Lactate", value: 1.7},
  //   {key: "Creatinine", value: 1.1},
  //   {key: "BUN", value: 10},
  //   {key: "Hematocrit", value: 38},
  //   {key: "Albumin", value: 3.8},
  //   {key: "Bilirubin", value: 0.4},
  //   {key: "age_num", value: 26},
  //   {key: "Respiratory", value: 26}
  // ];
  //
  // const debugJoeData = [
  //   {key: "Albumin", value: 4.7},
  //   {key: "BUN", value: 9},
  //   {key: "Bilirubin", value: 0},
  //   {key: "Creatinine", value: 0},
  //   {key: "Glucose", value: 90},
  //   {key: "Hematocrit", value: 45},
  //   {key: "Lactate", value: 0},
  //   {key: "Sodium", value: 143},
  //   {key: "WBC", value: 6.4},
  //   {key: "Platelets", value: 224},
  //   {key: "Hemoglobin", value: 15.2},
  //   {key: "Potassium", value: 4.2},
  //   {key: "Phosphate", value: 0},
  //   {key: "age_num", value: 41},
  //   {key: "DBP", value: 85},
  //   {key: "SBP", value: 125},
  //   {key: "Heart", value: 88},
  //   {key: "Respiratory", value: 15},
  //   {key: "Temperature", value: 36.666667}
  // ];

  if (vals.length > 0) {
    vals.push({key: 'age_num', value: pd.calculateAge(pr.patient.birthDate)});
    const result = await callClassifier('sepsis', vals, pr.patientId);
    console.debug("Classifier response:", result);

    const updateResult = await pd.updatePatientRecord(pr, {
      assessment: {code: 'sepsis', display: 'Sepsis', result, timestamp: new Date().toISOString()}
    })
    console.debug("Update result:", updateResult);

    const reportRequest = await generateReportRequest(pr, panelData, result);
    console.debug("Report request:", JSON.stringify(reportRequest));
    const qResponse = await sendQueueMessage(
      process.env.REPORT_REQUEST_QUEUE_URL,
      {},
      JSON.stringify(reportRequest)
    )

    // Audit log: Assessment queued for reporting
    if (qResponse && reportRequest.reportId) {
      await logAssessmentQueuedForReporting(
        pr.patientId,
        pr.orgId,
        reportRequest.reportId,
        process.env.REPORT_REQUEST_QUEUE_URL,
        qResponse
      );
    }
  }
}

function capitalizeString(str) {
  if (typeof str !== 'string' || str.length === 0) {
    return ""; // Handle non-string or empty input
  }
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

/**
 * Get organization name from organization ID
 * This could be enhanced to fetch from a database or API lookup
 * For now, using a simple mapping approach
 */
function getOrganizationName(orgId) {
  // Organization ID to name mapping - this could be moved to configuration or database lookup
  const organizationMap = {
    '3401': 'Graivier Center',
    // Add more organization mappings as needed
  };

  return organizationMap[orgId] || `Organization ${orgId}`;
}

function getNotes(o, codes) {
  let note = '';
  if (o.interpretation) {
    note = o.interpretation;
    // console.debug("Interpretation:", o.interpretation);
    if (codes && codes[note]) {
      // console.debug("Mapped interpretation:", o.interpretation, codes[o.interpretation]);
      note = codes[o.interpretation].display;
    }
  } else if (o.high) {
    // note = o.value > o.high ? 'High' : (o.value < o.low) ? 'Low' : '';
  }
  // console.debug("Note:", note);
  return note;
}

function isAbnormal(o) {
  return (o.interpretation && o.interpretation !== 'N')
    || (o.high && o.value > o.high)
    || (o.low && o.value < o.low);
}

const generateReportRequest = async (pr, pd, assessResult) => {
  const codes = await getInterpCodes();
  // console.debug("Codes:", codes);
  const interpMap = _.keyBy(codes, 'code');
  // console.debug("Map:", interpMap);

  return {
    reportId: ulid(),
    reportType: "risk-assessment",
    patientId: pr.patientId,
    organizationId: pr.orgId,
    organizationInfo: pr.organizationInfo || {
      id: pr.orgId,
      name: getOrganizationName(pr.orgId) // Fallback to helper function if not provided
    },
    patient: {
      id: pr.patient.ehrId,
      name: [
        {given: [pr.patient.firstName], family: pr.patient.lastName},
      ],
      gender: capitalizeString(pr.patient.gender),
      birthDate: pr.patient.birthDate,
    },
    assessments: [{
      id: ulid(),
      type: "Sepsis Risk Assessment",
      riskLevel: assessResult.status,
      timestamp: new Date().toISOString(),
    }],
    labResults: Object.entries(pd.panels).map(([k, p]) => ({
      sectionName: p.display,
      tests: pd.groups[k].map(o => ({
        name: o.display,
        result: o.value,
        notes: getNotes(o, interpMap),
        // ...(o.high ? {referenceRange: `${o.low}-${o.high}`} : {}),
        ...(o.units ? {units: o.units} : {}),
        dateTime: o.timestamp,
        isAbnormal: false, // isAbnormal(o),
      }))
    })),
    reportMeta: {
      generatedAt: new Date().toISOString(),
      requestedBy: 'polling'
    }
  }
}

export const assessmentHandler = async (event, context) => {
  console.log('🏥 Assessment Engine started', {
    requestId: context.awsRequestId,
    eventSource: event.Records ? 'SQS' : event.source || 'Direct',
    recordCount: event.Records?.length || 1
  });
  initializeServices();
  // console.debug("Interp codes:", await getInterpCodes())
  try {
    const assessData = await processBatch(event.Records, context, processAssessment);
  } catch (error) {
    console.error('❌ Patient record processor failed:', error);
    throw error;
  }
}
