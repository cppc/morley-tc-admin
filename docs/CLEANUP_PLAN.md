# Code Cleanup Plan - Phase 3 & 4 Complete

## Overview
After successfully completing Phase 3 (Lambda refactoring) and Phase 4 (Layer rationalization), we have old code that is no longer used and can be safely removed.

## ✅ Verification Complete

### CDK References Checked
- ✅ `lambda-layers.js` uses `lambda/layers-new` only
- ✅ `lambda-functions.js` uses new function directories:
  - `patient-processing` (not patient-processor)
  - `report-generation` (not report-generator)
  - `shared-infrastructure`
- ✅ No references to old directories found in `lib/` CDK code

### Deployment Verified
- ✅ Successfully deployed with new structure (Oct 24, 2025)
- ✅ All Lambda functions updated with new layers
- ✅ State machine execution tested successfully
- ✅ Lambda functions loading dependencies correctly

## 🗑️ Safe to Remove

### 1. Old Lambda Function Directories

#### `lambda/functions/patient-processor/`
**Status**: OBSOLETE - Replaced by `patient-processing/`

**Contains**:
- `app.js` - Old monolithic handler
- `patient-data.js` - Moved to layers
- `codes.js` - Logic moved to services
- `tc-admin.js` - Moved to patient-processing/
- `node_modules/` - Duplicated dependencies

**Size**: ~100MB (with node_modules)

**Removal Safety**: ✅ SAFE
- Not referenced in CDK
- Functionality replaced by new modular handlers
- All code migrated to new structure

---

#### `lambda/functions/report-generator/`
**Status**: OBSOLETE - Replaced by `report-generation/`

**Contains**:
- Old PDF generation code
- `pdfGenerator.js`, `pdfMakeGenerator.js`
- Test files
- Legacy report logic

**Size**: ~50MB

**Removal Safety**: ✅ SAFE
- Not referenced in CDK
- New report-generation/ handlers deployed and working
- Services properly extracted

---

### 2. Old Lambda Layer Directories

#### `lambda/layers/` (entire directory)
**Status**: OBSOLETE - Replaced by `lambda/layers-new/`

**Contains**:
- `api-utils/` - Merged into aws-services and data-services
- `datastore/` - Became database-layer
- `tc-common/` - Became core-utilities
- `pdf-generation/` - Refactored in layers-new/pdf-generation
- `healthcare-data/` - Moved to layers-new/healthcare-data

**Size**: ~400MB (with all node_modules)

**Removal Safety**: ✅ SAFE
- CDK uses `lambda/layers-new` exclusively
- All content migrated to new factored layers
- Zero duplication achieved
- All dependencies installed in new layers

---

## 📋 Cleanup Execution Plan

### Step 1: Final Verification (DO THIS FIRST)
```bash
# Verify CDK references
grep -r "lambda/layers[^-]" lib/ --include="*.js"
grep -r "patient-processor\|report-generator" lib/ --include="*.js"

# Should return: No references found
```

### Step 2: Create Backup (Recommended)
```bash
# Create archive of old code for reference
cd /Users/cppc/projects/morley-tc-admin/lambda
tar -czf ../old-lambda-code-backup-$(date +%Y%m%d).tar.gz \
  functions/patient-processor \
  functions/report-generator \
  layers
```

### Step 3: Remove Old Function Directories
```bash
cd /Users/cppc/projects/morley-tc-admin/lambda/functions

# Remove old function directories
rm -rf patient-processor/
rm -rf report-generator/
```

**Space Freed**: ~150MB

### Step 4: Remove Old Layer Directory
```bash
cd /Users/cppc/projects/morley-tc-admin/lambda

# Remove entire old layers directory
rm -rf layers/
```

**Space Freed**: ~400MB

### Step 5: Rename layers-new to layers
```bash
cd /Users/cppc/projects/morley-tc-admin/lambda

# Rename to canonical name
mv layers-new layers
```

### Step 6: Update CDK Reference
```bash
# Update lambda-layers.js to use 'layers' instead of 'layers-new'
```

Edit `lib/constructs/lambda-layers.js` line 13:
```javascript
// FROM:
code: Code.fromAsset(path.join(process.cwd(), 'lambda', 'layers-new', id)),

// TO:
code: Code.fromAsset(path.join(process.cwd(), 'lambda', 'layers', id)),
```

### Step 7: Deploy and Verify
```bash
# Test CDK synthesis
npm run cdk synth

# Deploy changes
npm run cdk -- deploy -c env_name=temp --require-approval never

# Test state machine
aws stepfunctions start-execution \
  --state-machine-arn <arn> \
  --input '{"options":{"log":true}}'
```

### Step 8: Update Documentation
- ✅ Update LAYER_ARCHITECTURE.md to reference `lambda/layers`
- ✅ Update README.md if it references old structure
- ✅ Mark cleanup complete in EXTRACTION_STATUS.md

---

## 📊 Space Savings Summary

| Item | Current Size | After Cleanup |
|------|-------------|---------------|
| lambda/functions/patient-processor | ~100MB | Removed |
| lambda/functions/report-generator | ~50MB | Removed |
| lambda/layers (old) | ~400MB | Removed |
| **Total Space Freed** | **~550MB** | ✅ |

---

## 🔄 Rollback Plan

If issues arise after cleanup:

1. **Restore from backup**:
   ```bash
   cd /Users/cppc/projects/morley-tc-admin
   tar -xzf old-lambda-code-backup-YYYYMMDD.tar.gz -C lambda/
   ```

2. **Revert CDK changes** (git):
   ```bash
   git checkout lib/constructs/lambda-layers.js
   ```

3. **Redeploy**:
   ```bash
   npm run cdk deploy
   ```

---

## ✅ Success Criteria

- [ ] All old directories removed
- [ ] layers-new renamed to layers
- [ ] CDK updated to use new path
- [ ] Deployment successful
- [ ] State machine execution works
- [ ] ~550MB disk space freed
- [ ] Documentation updated

---

## 🎯 Final Project Structure

```
lambda/
├── functions/
│   ├── patient-processing/      # ✅ Active
│   ├── report-generation/       # ✅ Active
│   └── shared-infrastructure/   # ✅ Active
└── layers/                      # ✅ Active (renamed from layers-new)
    ├── core-utilities/
    ├── data-services/
    ├── database-layer/
    ├── aws-services/
    ├── pdf-generation/
    └── healthcare-data/
```

**Clean, optimized, zero duplication! 🚀**
