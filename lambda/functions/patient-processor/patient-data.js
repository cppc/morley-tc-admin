import axios from 'axios';
import lodash from 'lodash';
import {deepClone} from '@medplum/core'
import {GetSecretValueCommand, SecretsManagerClient} from "@aws-sdk/client-secrets-manager";
import FormData from 'form-data';
import {Datastore} from '/opt/lib/datastore/db.js';
import {logFhirRequest, logError, logPatientRecordCreated, logPatientRecordUpdated} from '/opt/nodejs/lib/audit-logger.js';

import {DynamoRepository} from "/opt/lib/fhir/dynamoFHIRRepository.js"

const {get, mapValues, reduce, keys, keyBy, toPairs} = lodash;

let clientId, clientSecret;
let SECRET_ID = process.env.SECRET_ID;
const secretsClient = new SecretsManagerClient({})
const repository = new DynamoRepository(process.env.RESOURCE_TABLE_NAME);
const patientDataRepository = new Datastore("PatientRecord", {
  primaryKey: "PK",
  sortKey: "SK"
});

const getCredentials = async (id) => {
  if (id) {
    const cmd = new GetSecretValueCommand({
      SecretId: SECRET_ID
    });
    const secretResponse = await secretsClient.send(cmd);
    const creds = JSON.parse(secretResponse.SecretString);
    clientId = creds.clientId;
    clientSecret = creds.clientSecret;
  } else {
    throw new Error('invalid credentials')
  }
}

export const authorizer = async () => {
  if (!clientId || !clientSecret) {
    await getCredentials(SECRET_ID)
  }

  let data = new FormData();
  data.append('client_id', clientId);
  data.append('client_secret', clientSecret);
  data.append('grant_type', 'client_credentials');

  try {
    const config = {
      method: 'post',
      maxBodyLength: Infinity,
      url: 'https://api.secure.thoroughcare.com/oauth/token',
      headers: {
        ...data.getHeaders(),
        // 'Accept': 'application/json',
        // 'Content-Type': 'multipart/form-data'
      },
      data,
    };

    const response = await axios.request(config);

    console.debug("Token:", response);

    // Audit log successful authorization
    await logFhirRequest('POST', '/oauth/token', response.status, {
      grantType: 'client_credentials'
    });

    return response.data;

  } catch (error) {
    console.error('Error:', error);

    // Audit log authorization failure
    await logError(error, {
      operation: 'oauth-token',
      endpoint: '/oauth/token',
      status: error.response?.status || 500
    });

    return {
      statusCode: error.response?.status || 500,
      body: JSON.stringify({
        message: error.message
      })
    };
  }
}

const authHeader = tok => `Bearer ${tok}`;

export const resourceRetriever = async (base, resourceType, token, options = {}) => {
  let config, result = null;
  if (resourceType && token) {
    config = {
      method: 'get',
      maxBodyLength: Infinity,
      url: `${base}/${resourceType}/${options.id}`,
      headers: {
        'Authorization': authHeader(token)
      }
    }
    if (options.id) {
      config.url = `${base}/${resourceType}/${options.id}`;
    } else {
      config.url = `${base}/${resourceType}`;
    }
    config.params = {
      ...options,
    }

    try {
      const response = await axios.request(config);
      console.debug(response);
      result = response.data.entry;

      // Audit log successful FHIR resource retrieval
      await logFhirRequest('GET', `/${resourceType}`, response.status, {
        resourceType,
        resourceCount: result?.length || 0,
        hasOptions: Object.keys(options).length > 0
      });

    } catch (e) {
      console.error('Error:', e);

      // Audit log FHIR resource retrieval failure
      await logError(e, {
        operation: 'resource-retrieval',
        resourceType,
        endpoint: `/${resourceType}`,
        status: e.response?.status || 500
      });
    }
  }
  return result;
}

export const resourceLogger = async (items) => {
  const response = await repository.createBatch(items)
  console.debug(response);
  return response;
}

const readPath = (obj, path) => get(obj, path);

const patientResourceFields = {
  firstName: r => readPath(r, 'name[0].given[0]'),
  lastName: r => readPath(r, 'name[0].family'),
  birthDate: r => readPath(r, 'birthDate'),
  gender: r => readPath(r, 'gender'),
  ehrId: r => readPath(r, 'identifier[0].value'),
  orgId: r => readPath(r, 'managingOrganization.reference')?.split('/')[1],
  patientId: r => readPath(r, 'id')?.toString(),
}

import { extractObservationTimestamp, createTimestampRecord, getCurrentTimestamp } from '/opt/nodejs/lib/utils/dateTimeUtils.js';

const observationFields = {
  id: r => readPath(r, 'id'),
  code: r => readPath(r, 'code.coding[0].code'),
  display: r => readPath(r, 'category[0].coding[0].code').startsWith('vital') ? undefined : readPath(r, 'code.coding[0].display'),
  units: r => readPath(r, 'category[0].coding[0].code').startsWith('vital') ? readPath(r, 'code.coding[0].display') : undefined,
  system: r => readPath(r, 'code.coding[0].system'),
  type: r => readPath(r, 'category[0].coding[0].code'),
  value: r => Number(readPath(r, 'valueQuantity.value')),
  interpretation: r => readPath(r, 'interpretation[0].coding[0].code') || undefined,
  timestamp: r => extractObservationTimestamp(r),
}

const fromResource = (r, f) => mapValues(f, (v) => v(r))

export const fromObservationResource= obs => fromResource(obs, observationFields);

//
//
const mapChanges = (a, b) => {
  return reduce(keys(b), (c, k) => {
    if (k && b[k]) {
      if (!a || a[k] === undefined || a[k] !== b[k]) {
        c[k] = b[k];
      }
    }
    return c;
  }, {});
}

const mapObservationChanges = (a, b) => {
  let changed = [];
  const om = keyBy(a, 'code');
  return reduce(b, (c, o) => {
    const ac = om[b.code];
    if (!ac || o.timestamp > ac.timestamp) {
      c.push(o)
    }
    return c;
  }, changed);
}

export const fromPatientResource = (patient, observations = []) => {
  console.debug("Patient from resources:", patient, observations);
  const patientResource = fromResource(patient, patientResourceFields);
  console.debug("Patient:", patientResource);
  observations = observations.map(o => fromResource(o, observationFields));
  return {
    ...initializePatientRecord(`${patientResource.orgId}`, `${patientResource.patientId}`),
    patient: patientResource,
    observations,
  }
};

const makePatientKey = p => ({
  PK: `${p.orgId}`,
  SK: `${p.patientId}`
})

export const createPatientRecord = async (patient) => {
  const record = await patientDataRepository.create({
    ...makePatientKey(patient),
    ...patient
    // ...deepClone(patient)
  });
  
  // Audit log: Patient record created
  await logPatientRecordCreated(record);
  
  return record;
}

export const initializePatientRecord = (orgId = '', patientId = '') => ({
  orgId: orgId.toString(),
  patientId: patientId.toString(),
  patient: {},
  observations: [],
  assessment: {},
  ...createTimestampRecord()
});

export const patientRecord = async (orgId, patientId) => {
  let currentRecord = await patientDataRepository.get(orgId, patientId);
  console.debug("Current record:", currentRecord);
  return currentRecord;
}

export const calculateChanges = (pr, data) => {
  const patientChanges = mapChanges(pr.patient, data.patient);

  const observationChanges = mapObservationChanges(
    pr.observations,
    data.observations ? data.observations : []);

  let updates = [];
  let attributeNames = {};
  let attributeValues = {};

  toPairs(patientChanges).forEach(([k, v], index) => {
    const nameKey = `#a${index + 1}`;
    const valKey = `:a${index + 1}`;
    attributeNames[nameKey] = k;
    attributeValues[valKey] = v;
    updates.push([nameKey, valKey])
  });

  if (observationChanges.length > 0) {
    attributeNames["#oln"] = "observations";
    attributeValues[":olv"] = observationChanges;
    updates.push(['#oln', "list_append(#oln, :olv)"]);
  }

  if (data.assessment) {
    attributeNames["#asn"] = "assessment";
    attributeValues[":asv"] = data.assessment;
    updates.push(["#asn", ":asv"]);
  }

  console.debug("Updates:", updates);

  if (updates.length > 0) {
    return {
      attributeNames,
      attributeValues,
      updates
      // `SET ${updates.map(([n, v]) => (n + " = " + v)).join(', ')}`
    }
  }
  return null;
}

export const putPatientRecord = async (record) => {
  return patientDataRepository.create({
    ...record,
    ...createTimestampRecord(record)
  });
}

export const updatePatientRecord = async (pr, data) => {
  console.debug("Update patient record:", pr, data);
  const updates = calculateChanges(pr, data);
  if (updates) {
    console.debug(">>> Update patient record:", pr, data, updates);
    const result = await patientDataRepository.updateWithInput({
      Key: makePatientKey(pr),
      ExpressionAttributeNames: updates.attributeNames,
      ExpressionAttributeValues: updates.attributeValues,
      UpdateExpression: `SET ${updates.updates.map(([n, v]) => (n + " = " + v)).join(', ')}`
    });
    
    // Audit log: Patient record updated
    await logPatientRecordUpdated(pr, data);
    
    return result;
  }
  console.debug("/// Update patient skipped:", pr, data, updates);
  return null;
}

export function calculateAge(dateOfBirth) {
  const today = new Date();
  const birthDate = new Date(dateOfBirth);

  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDifference = today.getMonth() - birthDate.getMonth();

  if (monthDifference < 0 || (monthDifference === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }

  return age;
}

