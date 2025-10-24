const codeMap = {
  Vitals: {
    // Urine: {LOINC: ['9192-6', '3167-4']},
    Respiratory: {LOINC: ['9279-1'], FLWFDC: ['RESP'], TC: ['respiratory_rate']},
    Temperature: {LOINC: ['8310-5'], FLWFDC: ['TEMP'], TC: ['body_temperature']},
    Heart: {LOINC: ['8867-4'], FLWFDC: ['HR'], TC: ['avg_heart_rate', 'resting_heart_rate', 'pulse']},
    MeanBP: {LOINC: ['8478-0', '76214-6', '76536-2', '76537-0'], TC: []},
    DBP: {LOINC: ['8462-4'], TC: ['diastolic']},
    SBP: {LOINC: ['8480-6'], TC: ['systolic']},
    BP: {FLWFDC: ['BP'], TC: ['blood_pressure']}
  },
  Results: {
    Urine: {LOINC: ['9192-6', '3167-4']},
    Glucose: {
      LOINC: ['2345-7'],
      LN: ['2345-7', 'GLU']
    },
    WBC: {
      LOINC: ['6690-2', '26464-8'],
      LN: ['6690-2', '26464-8', 'WBC2D', 'WBC']
    },
    Sodium: {
      LOINC: ['2951-2'],
      LN: ['NA', '2951-2'],
      TC: ['sodium'],
    },
    PH_Artery: {
      LOINC: ['2744-1'],
      LN: ['PH', '2744-1']
    },
    PH_Urine: {LOINC: ['2756-5'], LN: ['UPH', '2756-5']},
    Hematocrit: {
      LOINC: ['4544-3'],
      LN: ['4544-3']
    },
    Creatinine: {
      LOINC: ['2160-0'],
      LN: ['CREA', '2160-0']
    },
    Albumin: {
      LOINC: ['1759-0'],
      LN: ['ALB', '1759-0']
    },
    Hemoglobin: {
      LOINC: ['718-7'],
      LN: ['718-7']
    },
    Chloride: {
      LOINC: ['2075-0'],
      LN: ['2075-0']
    },
    Platelets: {
      LOINC: ['777-3'],
      LN: ['777-3']
    },
    Potassium: {
      LOINC: ['2823-3'],
      LN: ['2823-3']
    },
    Calcium: {
      LOINC: ['17861-6'],
      LN: ['17861-6'],
      TC: ['calcium']
    },
    Phosphate: {
      LOINC: ['2777-1'],
      LN: ['2777-1']
    },
    pO2_Artery: {LOINC: ['2703-7'], LN: ['PO2', '2703-7']},
    pO2_Venous: {LOINC: ['2705-2'], LN: ['PO2V', '2705-2']},
    Lactate: {
      LOINC: ['2524-7'],
      LN: ['LA', '2524-7']
    },
    Bilirubin: {
      LOINC: ['1975-2'],
      LN: ['TBIL', '1975-2']
    },
    BUN: {
      LOINC: ['3094-0'],
      LN: ['BUN', '3094-0']
    },
    PCO2: {
      LOINC: ['2028-9'],
      LN: ['CO2', '2028-9']
    },
    FiO2: {LOINC: ['19993-5', '19994-3', '19996-8'], LN: ['FIO2', '19993-5', '19994-3', '19996-8']}
  }
};

const codes = {
  'TC': {
    'systolic': {desc: 'Systolic Blood Pressure', high: 120.0, low: 90.0},
    'diastolic': {desc: 'Diastolic Blood Pressure', high: 80.0, low: 60.0},
    'pulse': {desc: 'Pulse Rate', high: 100.0, low: 60.0},
    'respiratory_rate': {desc: 'Respiratory Rate', high: 20.0, low: 12.0},
    'body_temperature': {desc: 'Body Temperature', high: 99.0, low: 97.0},
    'body_height': {desc: 'Body Height'},
    'body_weight': {desc: 'Body Weight'},
    'blood_pressure': {desc: 'Blood Pressure'},
    'avg_heart_rate': {desc: 'Average Heart Rate', high: 100.0, low: 60.0},
    'resting_heart_rate': {desc: 'Resting Heart Rate', high: 100.0, low: 60.0},
    'sodium': {desc: 'Sodium', high: 147.0, low: 135.0},
    'calcium': {desc: 'Calcium', high: 10.5, low: 8.5},
    'spo2': {desc: 'Oxygen saturation', high: 100.0, low: 92.0},
  },
  'LN': {
    'BUN': {desc: 'BUN'},
    'CO2': {desc: 'CO2'},
    'FIO2': {desc: 'FIO2'},
    'TBIL': {desc: 'TBIL'},
    'DBIL': {desc: 'DBIL'},
    'PO2': {desc: 'PO2'},
    'PO2V': {desc: 'PO2V'},
    'ALB': {desc: 'ALB'},
    'CREA': {desc: 'CREA'},
    'HCT': {desc: 'HCT'},
    'PH': {desc: 'PH'},
    'NA': {desc: 'NA'},
    'WBC': {desc: 'WBC'},
    'WBC2D': {desc: 'WBC2D'},
    'GLU': {desc: 'GLU'},
  },
  'FLWFDC': {
    'RESP': {desc: 'Respiration'},
    'TEMP': {desc: 'Temperature'},
    'BP': {desc: 'Blood pressure'},
    'HR': {desc: 'Heart rate'},
  },
  'LOINC': {
    '9192-6': {desc: 'Urine output 24 hour', high: 2000.0, low: 800.0},
    '718-7': {desc: 'Hemoglobin (Bld) [Mass/Vol]', high: {M: 17.5, F: 15.5}, low: {M: 13.5, F: 12.0}},
    '2075-0': {desc: 'Chloride [Moles/Vol]', high: 106.0, low: 96.0},
    '777-3': {desc: 'Platelets Auto (Bld) [#/Vol]', high: 450000.0, low: 150000.0},
    '2823-3': {desc: 'Potassium [Moles/Vol]', high: 5.2, low: 3.6},
    '3167-4': {desc: 'Volume of 24 hour Urine', high: 2000.0, low: 800.0},
    '9279-1': {desc: 'Respiratory rate', high: 25.0, low: 12.0},
    '8310-5': {desc: 'Body temperature', high: 99.0, low: 97.0},
    '8478-0': {desc: 'Mean blood pressure', high: 100.0, low: 70.0},
    '76214-6': {desc: 'Invasive Mean blood pressure', high: 100.0, low: 70.0},
    '76536-2': {desc: 'Mean blood pressure by Noninvasive', high: 100.0, low: 70.0},
    '76537-0': {desc: 'Blood pressure device Cuff pressure.mean', high: 100.0, low: 0.0},
    '8462-4': {desc: 'Diastolic blood pressure', high: 80.0, low: 60.0},
    '8480-6': {desc: 'Systolic blood pressure', high: 120.0, low: 90.0},
    '8867-4': {desc: 'Heart rate', high: 100.0, low: 60.0},
    '15074-8': {desc: 'Glucose [Moles/volume] in Blood', high: 110.0, low: 82.0},
    '21305-8': {desc: 'Glucose [Mass/volume] in 24 hour Urine', high: 110.0, low: 82.0},
    '40858-3': {desc: 'Glucose [Mass/volume] in Capillary blood --baseline', high: 110.0, low: 82.0},
    '1547-9': {desc: 'Glucose [Mass/volume] in Serum or Plasma --baseline', high: 110.0, low: 82.0},
    '14768-6': {desc: 'Glucose [Moles/volume] in Serum or Plasma --baseline', high: 110.0, low: 82.0},
    '6690-2': {desc: 'Leukocytes [#/volume] in Blood by Automated count', high: 11.0, low: 4.0},
    '2951-2': {desc: 'Sodium [Moles/volume] in Serum or Plasma', high: 147.0, low: 135.0},
    '2744-1': {desc: 'pH of Arterial blood', high: 7.45, low: 7.35},
    '2756-5': {desc: 'pH of Urine', high: 8.0, low: 5.0},
    '20570-8': {
      desc: 'Hematocrit [Volume Fraction] of Blood',
      high: {M: 54.0, F: 36.0},
      low: {M: 40.0, F: 36.0}
    },
    '48703-3': {
      desc: 'Hematocrit [Volume Fraction] of Blood by Estimated',
      high: {M: 54.0, F: 36.0},
      low: {M: 40.0, F: 36.0}
    },
    '4544-3': {
      desc: 'Hematocrit [Volume Fraction] of Blood by Automated count',
      high: {M: 54.0, F: 36.0},
      low: {M: 40.0, F: 36.0}
    },
    '2160-0': {desc: 'Creatinine', high: {M: 1.2, F: 1.1}, low: {M: 0.6, F: 0.5}},
    '1759-0': {desc: 'Albumin/Globulin (Mass Ratio) in Serum or Plasma', high: 5.4, low: 3.4},
    '2703-7': {desc: 'Oxygen [Partial pressure] in Arterial blood', high: 100.0, low: 75.0},
    '2705-2': {desc: 'Oxygen [Partial pressure] in Arterial blood', high: 100.0, low: 75.0},
    '2524-7': {desc: 'Lactate [Moles/volume] in Serum or Plasma'},
    '32693-4': {desc: 'Lactate [Moles/volume] in Blood'},
    '30242-2': {desc: 'Lactate [Mass/volume] in Arterial blood'},
    '32133-1': {desc: 'Lactate [Moles/volume] in Plasma venous'},
    '2532-0': {desc: 'Lactate dehydrogenase [Enzymatic activity/volume] in Serum or Plasma'},
    '1975-2': {desc: 'Bilirubin.total [Mass/volume] in Serum or Plasma', high: 1.2, low: 0.1},
    '15152-2': {desc: 'Bilirubin.conjugated [Mass/volume] in Serum or Plasma', high: 0.3},
    '1968-7': {desc: 'Bilirubin.direct [Mass/volume] in Serum or Plasma', high: 0.3},
    '1971-1': {desc: 'Bilirubin.indirect [Mass/volume] in Serum or Plasma', high: 1.2, low: 0.1},
    '42719-5': {desc: 'Bilirubin.total [Mass/volume] in Blood', high: 1.2, low: 0.1},
//Direct (also called conjugated) bilirubin: less than 0.3 mg/dL (less than 5.1 µmol/L) Total bilirubin: 0.1 to 1.2 mg/dL (1.71 to 20.5 µmol/L)
    '3094-0': {desc: 'Urea nitrogen [Mass/volume] in Serum or Plasma', high: 20.0, low: 5.0},
//The normal range of urea nitrogen in blood or serum is 5 to 20 mg/dl, or 1.8 to 7.1 mmol urea per liter.
    '2028-9': {desc: 'Carbon dioxide, total [Moles/volume] in Serum or Plasma', high: 29.0, low: 23.0},
    '19993-5': {desc: 'Oxygen/Inspired gas Inhaled gas by Gas dilution.rebreath'},
    '19994-3': {desc: 'Oxygen/Inspired gas setting [Volume Fraction] Ventilator'},
    '19996-8': {desc: 'Oxygen/Inspired gas Respiratory system --on ventilator'},
  },
};

export const describe_code = (system, code) => {
  // console.debug("Describe code:", system, code)
  if (codes[system]) {
    // console.debug("Found:", codes[system], code);
    return codes[system][code];
  }
  return `${system}:${code}: Unknown`;
};

export const diagInfo = (system, code) => {
  if (system && code) {
    return Object.keys(codeMap.Diagnosis).reduce((i, cat) => {
      const sys = codeMap.Diagnosis[cat][system];
      if (sys) {
        const valKey = Object.keys(sys).find(v => sys[v].includes(code));
        if (valKey) {
          i.push({
            cat, valKey,
            text: codes[system][code] || 'Unknown code'
          })
        }
      }
      return i;
    }, [])
  }

  return [];
};

const resultsInfo = (map, system, code) => {
  // console.debug('Lookup:', map, system, code);

  const result = Object.keys(map).reduce((i, cat) => {
    const catCodes = map[cat][system];

    if (catCodes && catCodes.includes(code)) {
      let info = {};

      if (codes[system] && codes[system][code]) {
        info = codes[system][code];
      } else {
        info = {desc: `${system}:${code}`};
      }

      i.push({
        cat,
        info
      });
    }
    return i;
  }, []);
  return result;
}

const lookup = (map, system, code) => {
  // console.debug('Lookup:', map, system, code);
  const info = resultsInfo(map, system, code);
  // console.debug('Lookup result:', info);
  if (info.length > 0)
    return info[0];
  else
    return {};
}

export const vitalsInfo = (system, code) => lookup(codeMap.Vitals, system, code);
export const labInfo = (system, code) => lookup(codeMap.Results, system, code);
