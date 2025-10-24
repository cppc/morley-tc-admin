#!/bin/bash

# ==============================================================================
# TC Reports Bucket Cleanup Script
# ==============================================================================
# This script empties and optionally deletes the S3 bucket used for storing
# generated PDF reports in the TC (TeleCare) stack.
# 
# Usage: ./scripts/cleanup-reports-bucket.sh <environment> [delete]
# Examples:
#   ./scripts/cleanup-reports-bucket.sh dev           # Empty bucket only
#   ./scripts/cleanup-reports-bucket.sh dev delete   # Empty and delete bucket
# ==============================================================================

if [ -z "$1" ]; then
    echo "Usage: $0 <environment> [delete]"
    echo "Examples:"
    echo "  $0 dev           # Empty bucket contents only"
    echo "  $0 dev delete    # Empty and delete bucket completely"
    exit 1
fi

ENVIRONMENT="$1"
DELETE_BUCKET="$2"
PROJECT_NAME="primo"
STACK_NAME="morley-tc-$ENVIRONMENT"
BUCKET_NAME="$PROJECT_NAME-tc-$ENVIRONMENT-reports"

echo "🧹 TC Reports Bucket Cleanup"
echo "========================================="
echo "📦 Stack: $STACK_NAME"
echo "🗂️  Bucket: $BUCKET_NAME"
echo "🌍 Environment: $ENVIRONMENT"
echo ""

# Get the directory where this script is located
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Call the generic cleanup script with the constructed bucket name
if [ "$DELETE_BUCKET" == "delete" ]; then
    "$SCRIPT_DIR/cleanup-s3-bucket.sh" "$BUCKET_NAME" delete
else
    "$SCRIPT_DIR/cleanup-s3-bucket.sh" "$BUCKET_NAME"
fi

# Check exit status
CLEANUP_EXIT_CODE=$?

if [ $CLEANUP_EXIT_CODE -eq 0 ]; then
    echo ""
    echo "💡 Quick Actions:"
    echo "   To redeploy the TC stack:"
    echo "     cd infra && ./deploy $ENVIRONMENT tc"
    echo ""
    echo "   To check other TC resources:"
    echo "     ./scripts/monitor-queues.sh $ENVIRONMENT"
fi

exit $CLEANUP_EXIT_CODE
