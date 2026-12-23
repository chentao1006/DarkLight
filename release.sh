#!/bin/bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

MANIFEST_PATH="chromium/manifest.json"
SAFARI_EXTENSION_MANIFEST_PATH="safari/Dark Light/Dark Light Extension/Resources/manifest.json"
XCODEPROJ_PATH="safari/Dark Light/Dark Light.xcodeproj/project.pbxproj"

# Ensure Homebrew/local bin is in PATH so the newer Git is used
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
# Read current version from manifest.json
CURRENT_VERSION="$(perl -ne 'if (/"version"\s*:\s*"([^"]+)"/) { print $1; exit }' "$MANIFEST_PATH")"

if [ -z "$CURRENT_VERSION" ]; then
    echo "Failed to read version from $MANIFEST_PATH"
    exit 1
fi

echo "==================================="
echo "Dark Light Release Wizard"
echo "==================================="
echo "Current version is: $CURRENT_VERSION"
read -p "Enter new version (or press Enter to keep $CURRENT_VERSION): " NEW_VERSION

if [ -z "$NEW_VERSION" ]; then
    NEW_VERSION=$CURRENT_VERSION
fi

echo ""
echo "Releasing version v$NEW_VERSION..."

CURRENT_BUILD_NUMBER="$(
    grep -Eo 'CURRENT_PROJECT_VERSION = [0-9]+' "$XCODEPROJ_PATH" \
        | sed -E 's/.*= ([0-9]+)/\1/' \
        | sort -nr \
        | head -n 1 \
        || true
)"
if [ -z "$CURRENT_BUILD_NUMBER" ]; then
    CURRENT_BUILD_NUMBER=0
fi
NEXT_BUILD_NUMBER=$((CURRENT_BUILD_NUMBER + 1))
echo "Incrementing Xcode build number: $CURRENT_BUILD_NUMBER -> $NEXT_BUILD_NUMBER"

# Always increment macOS app + Safari extension build number for each release
perl -i -pe "s/CURRENT_PROJECT_VERSION = [^;]+;/CURRENT_PROJECT_VERSION = $NEXT_BUILD_NUMBER;/g" "$XCODEPROJ_PATH"

# Update versions if changed
if [ "$NEW_VERSION" != "$CURRENT_VERSION" ]; then
    echo "Updating version strings..."
    # Update Chrome + Safari extension manifests
    perl -i -pe "s/\"version\"\s*:\s*\"[^\"]+\"/\"version\": \"$NEW_VERSION\"/" "$MANIFEST_PATH"
    perl -i -pe "s/\"version\"\s*:\s*\"[^\"]+\"/\"version\": \"$NEW_VERSION\"/" "$SAFARI_EXTENSION_MANIFEST_PATH"
    perl -i -pe "s/\"version\"\s*:\s*\"[^\"]+\"/\"version\": \"$NEW_VERSION\"/" "firefox/manifest.json"

    # Update macOS app + Safari extension MARKETING_VERSION in Xcode project
    perl -i -pe "s/MARKETING_VERSION = [^;]+;/MARKETING_VERSION = $NEW_VERSION;/g" "$XCODEPROJ_PATH"

    echo "Version updated in Chrome/Safari manifests and Xcode MARKETING_VERSION."
else
    echo "Version unchanged (build number still incremented)."
fi

# Package Chrome extension
mkdir -p dist
echo "Cleaning up old package files..."
rm -f dist/*.zip dist/*.xpi

ZIP_NAME="dist/dark-light-chrome-v$NEW_VERSION.zip"
echo "Packaging Chrome extension to $ZIP_NAME..."
rm -f "$ZIP_NAME"
cd chromium
zip -r "../$ZIP_NAME" . -x "*/.*" -x ".*" > /dev/null
cd ..
echo "Chrome extension packaged successfully."

# Package Firefox extension (standalone source tree, may diverge from chromium/)
FIREFOX_ZIP_NAME="dist/dark-light-firefox-v$NEW_VERSION.xpi"
echo "Packaging Firefox extension to $FIREFOX_ZIP_NAME..."
rm -f "$FIREFOX_ZIP_NAME"
cd firefox
zip -r "$ROOT_DIR/$FIREFOX_ZIP_NAME" . -x "*/.*" -x ".*" > /dev/null
cd "$ROOT_DIR"
echo "Firefox extension packaged successfully."

# Archive the production app and Safari extension without test.sh's premium override.
SCHEME="Dark Light"
ARCHIVE_MARKER="$(mktemp)"
trap 'rm -f "$ARCHIVE_MARKER"' EXIT
# Let Xcode name and place the archives. iOS covers both iPhone and iPad.
for PLATFORM in macOS iOS; do
    echo "Archiving $PLATFORM App Store build..."
    xcodebuild -project "${XCODEPROJ_PATH%/*}" -scheme "$SCHEME" \
        -configuration Release -destination "generic/platform=$PLATFORM" \
        -allowProvisioningUpdates archive
done

# Open only this release's archives in Organizer.
ARCHIVES=()
for INFO in "$HOME/Library/Developer/Xcode/Archives"/*/*.xcarchive/Info.plist; do
    [[ "$INFO" -nt "$ARCHIVE_MARKER" ]] || continue
    [[ "$(plutil -extract SchemeName raw "$INFO")" == "$SCHEME" ]] || continue
    [[ "$(plutil -extract ApplicationProperties.CFBundleVersion raw "$INFO")" == "$NEXT_BUILD_NUMBER" ]] || continue
    ARCHIVES+=("${INFO%/Info.plist}")
done
if [[ ${#ARCHIVES[@]} -ne 2 ]]; then
    echo "Could not locate both archives in Xcode Archives." >&2
    exit 1
fi
open -a Xcode "${ARCHIVES[@]}"

# Git commit and push
echo "Committing to git..."
git add .
git commit -m "chore: release v$NEW_VERSION" || echo "No changes to commit."

echo "Tagging v$NEW_VERSION..."
git tag -m "Release v$NEW_VERSION" "v$NEW_VERSION" || echo "Tag v$NEW_VERSION already exists."

echo "Pushing commits and tags to remote..."
git push
git push --tags

DOWNLOADS_DIR="$HOME/Downloads"
if [ -d "$DOWNLOADS_DIR" ]; then
    cp "$ZIP_NAME" "$FIREFOX_ZIP_NAME" "$DOWNLOADS_DIR/"
    echo "Extension packages copied to $DOWNLOADS_DIR"
else
    echo "Downloads folder not found; packages remain in $ROOT_DIR/dist"
fi

echo "Release v$NEW_VERSION completed successfully!"
