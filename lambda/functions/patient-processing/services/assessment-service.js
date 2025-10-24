/**
 * Assessment Service
 * Handles patient assessment processing and ML classification
 */

import * as pd from '/opt/nodejs/lib/patient-data.js';
import { callClassifier } from '/opt/lib/api/assessments/callClassifier.mjs';
import { getCodeBase, getInterpCodes, getPanels, SYSTEM_MAP } from '/opt/nodejs/lib/codes.js';
import { logAssessmentRequestReceived, logAssessmentQueuedForReporting } from '/opt/nodejs/lib/audit-logger.js';
import { ulid } from 'ulid';
import _ from 'lodash';

export class AssessmentService {
  constructor(options = {}) {
    this.enableAuditLogging = options.enableAuditLogging !== false;
  }

  /**
   * Process assessment - exact copy of original processAssessment function
   */
  async processAssessment(pr) {
    // Audit log: Assessment request received
    if (this.enableAuditLogging) {
      await logAssessmentRequestReceived(pr);
    }

    console.debug("Process Assessment:", pr);

    const codeBase = await getCodeBase(pr.observations, pr.patient);
    console.debug("Code base:", codeBase);

    const assess = this.getAssessments(pr, codeBase);
    console.debug("assessments:", assess);

    const {panels, codeMap} = await getPanels(codeBase);
    console.debug("Code panels:", panels, codeMap);

    const panelData = this.buildPanelData(pr.observations, codeMap, panels);
    console.debug("Panel data:", panelData);

    const mapValue = (o) => ((o.code === 'body_temperature' && o.units === 'F') ? ((Number(o.value) - 32) * (5/9)) : o.value);

    const vals = Object.entries(assess).map(([k, o]) => ({key: k, value: mapValue(o)}));

    if (vals.length > 0) {
      vals.push({key: 'age_num', value: pd.calculateAge(pr.patient.birthDate)});
      const result = await callClassifier('sepsis', vals, pr.patientId);
      console.debug("Classifier response:", result);

      const updateResult = await pd.updatePatientRecord(pr, {
        assessment: {code: 'sepsis', display: 'Sepsis', result, timestamp: new Date().toISOString()}
      })
      console.debug("Update result:", updateResult);

      const reportRequest = await this.generateReportRequest(pr, panelData, result);
      console.debug("Report request:", JSON.stringify(reportRequest));

      return {
        assessmentResult: result,
        reportRequest: reportRequest,
        shouldQueueReport: true
      };
    }

    return {
      assessmentResult: null,
      reportRequest: null,
      shouldQueueReport: false
    };
  }

  /**
   * Get assessments from patient record - exact copy from original
   */
  getAssessments(pr, codeBase) {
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

  /**
   * Build panel data structure - exact copy from original
   */
  buildPanelData(observations, codeMap, panels) {
    return observations.reduce((res, o) => {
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
  }

  /**
   * Generate report request - exact copy from original generateReportRequest
   */
  async generateReportRequest(pr, pd, assessResult) {
    const codes = await getInterpCodes();
    const interpMap = _.keyBy(codes, 'code');

    return {
      reportId: ulid(),
      reportType: "risk-assessment",
      patientId: pr.patientId,
      organizationId: pr.orgId,
      organizationInfo: pr.organizationInfo || {
        id: pr.orgId,
        name: this.getOrganizationName(pr.orgId)
      },
      patient: {
        id: pr.patient.ehrId,
        name: [
          {given: [pr.patient.firstName], family: pr.patient.lastName},
        ],
        gender: this.capitalizeString(pr.patient.gender),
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
          notes: this.getNotes(o, interpMap),
          ...(o.units ? {units: o.units} : {}),
          dateTime: o.timestamp,
          isAbnormal: false, // this.isAbnormal(o),
        }))
      })),
      reportMeta: {
        generatedAt: new Date().toISOString(),
        requestedBy: 'polling'
      }
    }
  }

  /**
   * Helper functions - exact copies from original
   */
  capitalizeString(str) {
    if (typeof str !== 'string' || str.length === 0) {
      return "";
    }
    return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
  }

  getOrganizationName(orgId) {
    const organizationMap = {
      '3401': 'Graivier Center',
    };
    return organizationMap[orgId] || `Organization ${orgId}`;
  }

  getNotes(o, codes) {
    let note = '';
    if (o.interpretation) {
      note = o.interpretation;
      if (codes && codes[note]) {
        note = codes[o.interpretation].display;
      }
    }
    return note;
  }

  isAbnormal(o) {
    return (o.interpretation && o.interpretation !== 'N')
      || (o.high && o.value > o.high)
      || (o.low && o.value < o.low);
  }

  /**
   * Log assessment queued for reporting
   */
  async logAssessmentQueuedForReporting(patientId, orgId, reportId, queueUrl, messageId) {
    if (this.enableAuditLogging) {
      try {
        await logAssessmentQueuedForReporting(patientId, orgId, reportId, queueUrl, messageId);
      } catch (error) {
        console.error('⚠️ Failed to log assessment queued for reporting:', error.message);
      }
    }
  }
}

export default AssessmentService;