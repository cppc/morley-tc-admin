import _ from "lodash";
import models from "./models.js";
import {logClassifierCallStarted, logClassifierResult} from '/opt/nodejs/lib/audit-logger.js';

export async function callClassifier(key, patientRecord, patientId = 'unknown') {
  let result;

  try {
    console.debug("Call classifier:", key, patientRecord);
    
    // Audit log: Classifier call started
    await logClassifierCallStarted(key, patientId, patientRecord);
    
    // response = patientRecord;
    const {handler, values} = models[key];
    console.debug("Classifier data:", handler, values);
    const response = await handler(_.filter(patientRecord, p => values.includes(p.key)));

    console.debug(response);
    let status = 'N/A';
    if (response && response.length > 0) {
      status = response[0] ? 'High' : 'Low';
    }
    console.debug("Assessment result:", status);
    result = {
      key,
      status
    }
    
    // Audit log: Classifier result
    await logClassifierResult(key, patientId, result);
    
  } catch (e) {
    console.debug("Caught:", e);
    result = null;
    
    // Audit log: Classifier failure
    await logClassifierResult(key, patientId, null);
  }
  return result;
}
