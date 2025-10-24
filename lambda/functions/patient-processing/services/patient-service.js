/**
 * Patient Service
 * Handles patient data operations with EXACT original logic
 */

import * as pd from '/opt/nodejs/lib/patient-data.js';
import { fromObservationResource } from '/opt/nodejs/lib/patient-data.js';
import { getCodeBase, SYSTEM_MAP } from '/opt/nodejs/lib/codes.js';
import { isNewerThan, compareTimestamps } from '/opt/nodejs/lib/utils/dateTimeUtils.js';
import { logPatientUpdateReceived } from '/opt/nodejs/lib/audit-logger.js';

export class PatientService {
  constructor(options = {}) {
    this.enableAuditLogging = options.enableAuditLogging !== false;
  }

  /**
   * Process patient update - exact copy of original logic
   */
  async processPatientUpdate(updateEvent) {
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
    });

    let currentPatientRecord = await pd.patientRecord(organizationId, patientId);
    const patientUpdate = await this.toPatientRecord(patient, observations);

    console.debug("Patient record:", currentPatientRecord);

    let newObservations;
    let allObservations;

    if (currentPatientRecord) {
      // Sort observations by timestamp descending and filter out old ones
      const lastUpdateTime = currentPatientRecord.updatedAt;

      newObservations = patientUpdate.observations
        .filter(obs => (
          !currentPatientRecord.observations.find(o => o.id === obs.id)
          && (!lastUpdateTime || isNewerThan(obs.timestamp, lastUpdateTime))));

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

      return {
        patientRecord: currentPatientRecord,
        shouldQueue: true,
        organizationInfo: updateEvent.organizationInfo || {
          id: organizationId,
          name: updateEvent.organizationName || this.getOrganizationName(organizationId)
        }
      };
    }
    
    return {
      patientRecord: currentPatientRecord,
      shouldQueue: false
    };
  }

  async toPatientRecord(patient, observations) {
    const cb = await getCodeBase(observations.map(fromObservationResource), patient);
    const pr = pd.fromPatientResource(patient, observations);

    const fromObs = pr.observations.map(observation => {
      const obsCode = cb[`${SYSTEM_MAP[observation.system]}#${observation.code}`];
      const obsClone = JSON.parse(JSON.stringify(observation));
      if (obsCode) {
        const {display, code, high, low, system, type, units, assessmentKey} = obsCode;
        return {
          display, code, high, low, system, type, units, assessmentKey,
          ...obsClone,
        }
      }
    });
    pr.observations = fromObs;
    return pr;
  }

  getOrganizationName(orgId) {
    const organizationMap = {
      '3401': 'Graivier Center',
    };
    return organizationMap[orgId] || `Organization ${orgId}`;
  }
}

export default PatientService;