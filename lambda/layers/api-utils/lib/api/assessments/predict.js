import axios from 'axios';

const SEPSIS_URL = () => process.env.SEPSIS_AI_URL
const PNEUMO_URL = () => process.env.PNEUMO_AI_URL
const API_HEADER = () => process.env.API_HEADER

const assessmentPrediction = async (url, patientData) => {
  console.debug('Sending:', patientData, 'to:', url);
  try {
    const response = await axios.post(url, patientData, {
      headers: {
        'x-api-header': API_HEADER()
      }
    });
    console.debug('AI response:', response);
    return response.data;
  } catch (e) {
    console.debug("error", e);
    return {status: -1}
  }
}

const prepareSepsisRecord = patientData => patientData.reduce((m, v) => {
  m[v.key] = v.value;
  return m;
}, {});

export const predictSepsisRisk = async patientData => {
  return await assessmentPrediction(SEPSIS_URL(), prepareSepsisRecord(patientData));
};

export const predictPneumoniaRisk = async patientData => {
  return await assessmentPrediction(PNEUMO_URL(), patientData);
};
