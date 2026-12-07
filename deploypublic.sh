#!/bin/bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

source "$SCRIPT_DIR/deploy-env.sh"

echo "🚀 Deploying public root files via SSH..."

REMOTE_PATH="public_html/colorfix"

deploy_ssh "mkdir -p '$REMOTE_PATH/playlists'"
deploy_ssh "mkdir -p '$REMOTE_PATH/public/fonts'"
deploy_rsync -avz --chmod=F644 \
  -e "$RSYNC_SSH" \
  .htaccess sitemap.php article.php playlist-share.php oauth-google.php qr.php card.php pv.php t.php "$REMOTE_TARGET:$REMOTE_PATH/"

# Keep Search Console ownership verification available in root-only deployments.
# Vite also copies this public asset to dist/ for regular site deployments.
deploy_rsync -avz \
  -e "$RSYNC_SSH" \
  "$SCRIPT_DIR/public/googlef6d155b84b5400fb.html" "$REMOTE_TARGET:$REMOTE_PATH/"

deploy_rsync -avz \
  -e "$RSYNC_SSH" \
  "$SCRIPT_DIR/public/robots.txt" "$REMOTE_TARGET:$REMOTE_PATH/"

deploy_rsync -avz --delete \
  -e "$RSYNC_SSH" \
  playlists/ "$REMOTE_TARGET:$REMOTE_PATH/playlists"

deploy_rsync -avz --delete \
  -e "$RSYNC_SSH" \
  public/fonts/ "$REMOTE_TARGET:$REMOTE_PATH/public/fonts/"

echo "✅ Public root deployment complete."
