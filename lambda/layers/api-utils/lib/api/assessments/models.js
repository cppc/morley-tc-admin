import {predictPneumoniaRisk, predictSepsisRisk} from "./predict.js";

export default {
  sepsis: {
    handler: predictSepsisRisk,
    values: [
      'Albumin', 'BUN', 'Bilirubin', 'Creatinine', 'Glucose', 'Hematocrit',
      'Lactate', 'Sodium', 'WBC', 'Platelets', 'Hemoglobin', 'Potassium',
      'Phosphate', 'age_num', 'SBP', 'DBP', 'Heart', 'Respiratory', 'Temperature'
    ]
  },
  pneumonia: predictPneumoniaRisk
}
