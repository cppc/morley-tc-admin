#!/bin/bash

# ==============================================================================
# Generic S3 Bucket Cleanup Script
# ==============================================================================
# This script empties and optionally deletes any S3 bucket.
# Handles versioned buckets with all object versions and delete markers.
#
# Usage: ./scripts/cleanup-s3-bucket.sh <bucket-name> [delete] [--quiet]
# Examples:
#   ./scripts/cleanup-s3-bucket.sh my-bucket-name           # Empty bucket only
#   ./scripts/cleanup-s3-bucket.sh my-bucket-name delete   # Empty and delete bucket
#   ./scripts/cleanup-s3-bucket.sh my-bucket-name delete --quiet  # No prompts
# ==============================================================================

show_usage() {
    echo "Usage: $0 <bucket-name> [delete] [--quiet]"
    echo "Examples:"
    echo "  $0 my-bucket-name           # Empty bucket contents only"
    echo "  $0 my-bucket-name delete    # Empty and delete bucket completely"
    echo "  $0 my-bucket-name delete --quiet  # No confirmation prompts"
}

if [ -z "$1" ]; then
    show_usage
    exit 1
fi

BUCKET_NAME="$1"
DELETE_BUCKET=""
QUIET_MODE=false

# Parse arguments
for arg in "$@"; do
    case $arg in
        delete)
            DELETE_BUCKET="delete"
            ;;
        --quiet)
            QUIET_MODE=true
            ;;
    esac
done

if [ "$QUIET_MODE" = false ]; then
    echo "🧹 S3 Bucket Cleanup"
    echo "========================================="
    echo "🗂️  Bucket: $BUCKET_NAME"
    echo ""
fi

# Verify the bucket exists
if [ "$QUIET_MODE" = false ]; then
    echo "🔍 Checking if bucket exists..."
fi

if ! aws s3api head-bucket --bucket "$BUCKET_NAME" 2>/dev/null; then
    if [ "$QUIET_MODE" = false ]; then
        echo "❌ Error: Bucket '$BUCKET_NAME' does not exist or is not accessible"
        echo "   Make sure:"
        echo "   - The bucket name is correct"
        echo "   - You have appropriate AWS permissions"
    fi
    exit 1
fi

if [ "$QUIET_MODE" = false ]; then
    echo "✅ Bucket exists: $BUCKET_NAME"
    echo ""
fi

# Get bucket info
BUCKET_REGION=$(aws s3api get-bucket-location --bucket "$BUCKET_NAME" --query 'LocationConstraint' --output text 2>/dev/null || echo "us-east-1")
if [ "$BUCKET_REGION" == "None" ]; then
    BUCKET_REGION="us-east-1"
fi

OBJECT_COUNT=$(aws s3api list-objects-v2 --bucket "$BUCKET_NAME" --query 'KeyCount' --output text 2>/dev/null || echo "0")
VERSIONED_OBJECTS=$(aws s3api list-object-versions --bucket "$BUCKET_NAME" --query 'length(Versions[])' --output text 2>/dev/null || echo "0")
DELETE_MARKERS=$(aws s3api list-object-versions --bucket "$BUCKET_NAME" --query 'length(DeleteMarkers[])' --output text 2>/dev/null || echo "0")

if [ "$QUIET_MODE" = false ]; then
    echo "📊 Bucket Information:"
    echo "   Region: $BUCKET_REGION"
    echo "   Current Objects: $OBJECT_COUNT"
    echo "   Versioned Objects: $VERSIONED_OBJECTS"
    echo "   Delete Markers: $DELETE_MARKERS"
    echo ""
fi

# Calculate total items to clean
TOTAL_ITEMS=$((VERSIONED_OBJECTS + DELETE_MARKERS))

if [ "$TOTAL_ITEMS" -eq 0 ]; then
    if [ "$QUIET_MODE" = false ]; then
        echo "✅ Bucket is already empty!"
    fi
    if [ "$DELETE_BUCKET" == "delete" ]; then
        if [ "$QUIET_MODE" = false ]; then
            echo ""
            echo "🗑️  Proceeding with bucket deletion..."
        fi
        aws s3api delete-bucket --bucket "$BUCKET_NAME" --region "$BUCKET_REGION"
        if [ $? -eq 0 ]; then
            if [ "$QUIET_MODE" = false ]; then
                echo "✅ Bucket '$BUCKET_NAME' deleted successfully!"
            fi
        else
            if [ "$QUIET_MODE" = false ]; then
                echo "❌ Failed to delete bucket '$BUCKET_NAME'"
            fi
            exit 1
        fi
    fi
    exit 0
fi

# Confirm cleanup (unless in quiet mode)
if [ "$QUIET_MODE" = false ]; then
    echo "⚠️  This will permanently delete $TOTAL_ITEMS items from the bucket"
    echo "   (including all versions and delete markers)"
    if [ "$DELETE_BUCKET" == "delete" ]; then
        echo "   AND delete the bucket itself"
    fi
    echo ""
    read -p "Are you sure you want to continue? [y/N]: " -n 1 -r
    echo ""

    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo "🚫 Cleanup cancelled"
        exit 0
    fi
    echo ""
    echo "🧹 Starting cleanup process..."
fi

# Empty the bucket (removes all objects and versions)
if [ "$QUIET_MODE" = false ]; then
    echo "🗑️  Emptying bucket contents..."
fi

aws s3 rm s3://"$BUCKET_NAME" --recursive --quiet

# Remove all object versions and delete markers
if [ "$VERSIONED_OBJECTS" -gt 0 ] || [ "$DELETE_MARKERS" -gt 0 ]; then
    if [ "$QUIET_MODE" = false ]; then
        echo "🗑️  Removing all object versions and delete markers..."
    fi

    # Create temporary files for batch deletion
    TEMP_VERSIONS="/tmp/versions-to-delete-$$.json"
    TEMP_DELETE_MARKERS="/tmp/delete-markers-to-delete-$$.json"

    # Get all versions and format for batch delete
    aws s3api list-object-versions --bucket "$BUCKET_NAME" --query 'Versions[].{Key:Key,VersionId:VersionId}' --output json > "$TEMP_VERSIONS" 2>/dev/null
    aws s3api list-object-versions --bucket "$BUCKET_NAME" --query 'DeleteMarkers[].{Key:Key,VersionId:VersionId}' --output json > "$TEMP_DELETE_MARKERS" 2>/dev/null

    # Delete versions if they exist
    if [ -s "$TEMP_VERSIONS" ] && [ "$(cat "$TEMP_VERSIONS")" != "[]" ]; then
        if [ "$QUIET_MODE" = false ]; then
            echo "   Deleting object versions..."
        fi
        aws s3api delete-objects --bucket "$BUCKET_NAME" --delete "{\"Objects\":$(cat "$TEMP_VERSIONS"),\"Quiet\":true}" >/dev/null
    fi

    # Delete markers if they exist
    if [ -s "$TEMP_DELETE_MARKERS" ] && [ "$(cat "$TEMP_DELETE_MARKERS")" != "[]" ]; then
        if [ "$QUIET_MODE" = false ]; then
            echo "   Deleting delete markers..."
        fi
        aws s3api delete-objects --bucket "$BUCKET_NAME" --delete "{\"Objects\":$(cat "$TEMP_DELETE_MARKERS"),\"Quiet\":true}" >/dev/null
    fi

    # Cleanup temporary files
    rm -f "$TEMP_VERSIONS" "$TEMP_DELETE_MARKERS"
fi

# Verify bucket is empty
REMAINING_OBJECTS=$(aws s3api list-objects-v2 --bucket "$BUCKET_NAME" --query 'KeyCount' --output text 2>/dev/null || echo "0")
REMAINING_VERSIONS=$(aws s3api list-object-versions --bucket "$BUCKET_NAME" --query 'length(Versions[])' --output text 2>/dev/null || echo "0")
REMAINING_MARKERS=$(aws s3api list-object-versions --bucket "$BUCKET_NAME" --query 'length(DeleteMarkers[])' --output text 2>/dev/null || echo "0")

# Convert potential "None" responses to "0"
[ "$REMAINING_OBJECTS" = "None" ] && REMAINING_OBJECTS="0"
[ "$REMAINING_VERSIONS" = "None" ] && REMAINING_VERSIONS="0"
[ "$REMAINING_MARKERS" = "None" ] && REMAINING_MARKERS="0"

if [ "$REMAINING_OBJECTS" -eq 0 ] && [ "$REMAINING_VERSIONS" -eq 0 ] && [ "$REMAINING_MARKERS" -eq 0 ]; then
    if [ "$QUIET_MODE" = false ]; then
        echo "✅ Bucket successfully emptied!"
    fi
else
    if [ "$QUIET_MODE" = false ]; then
        echo "⚠️  Warning: Some items may remain in the bucket"
        echo "   Objects: $REMAINING_OBJECTS, Versions: $REMAINING_VERSIONS, Markers: $REMAINING_MARKERS"
    fi
fi

# Delete bucket if requested
if [ "$DELETE_BUCKET" == "delete" ]; then
    if [ "$QUIET_MODE" = false ]; then
        echo ""
        echo "🗑️  Deleting bucket..."
    fi
    aws s3api delete-bucket --bucket "$BUCKET_NAME" --region "$BUCKET_REGION"
    if [ $? -eq 0 ]; then
        if [ "$QUIET_MODE" = false ]; then
            echo "✅ Bucket '$BUCKET_NAME' deleted successfully!"
        fi
    else
        if [ "$QUIET_MODE" = false ]; then
            echo "❌ Failed to delete bucket '$BUCKET_NAME'"
            echo "   The bucket may still contain objects or have a deletion policy preventing removal"
        fi
        exit 1
    fi
fi

if [ "$QUIET_MODE" = false ]; then
    echo ""
    echo "========================="
    echo "🎯 Cleanup Summary:"
    echo "   Bucket: $BUCKET_NAME"
    echo "   Items Removed: $TOTAL_ITEMS"
    if [ "$DELETE_BUCKET" == "delete" ]; then
        echo "   Bucket Status: DELETED"
    else
        echo "   Bucket Status: EMPTY"
    fi
fi
