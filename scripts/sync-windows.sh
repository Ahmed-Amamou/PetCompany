#!/usr/bin/env bash
# Mirrors this WSL checkout to a Windows folder so the overlay can run as a native Windows app.
# Usage: scripts/sync-windows.sh ["/mnt/c/Users/<you>/PetCompany"]
set -euo pipefail
WIN_HOME=$(wslpath "$(cmd.exe /c 'echo %USERPROFILE%' 2>/dev/null | tr -d '\r')")
DEST=${1:-"$WIN_HOME/PetCompany"}
mkdir -p "$DEST"
rsync -a --delete --exclude node_modules --exclude out --exclude dist --exclude .git ./ "$DEST/"
echo "Synced to $DEST"
echo "In PowerShell:  cd \"$(wslpath -w "$DEST")\"; npm install; npm run dev"
