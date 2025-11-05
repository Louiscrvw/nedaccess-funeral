# Quick script to cleanup dropdown duplicates on server
# Run this after deploying the cleanup scripts

$ServerIP    = "102.218.213.61"
$SshUser     = "deployer"
$SshPort     = 22
$SshKeyPath  = "$HOME\.ssh\id_ed25519"

Write-Host "🧹 Cleaning up dropdown duplicates on server..." -ForegroundColor Cyan
Write-Host ""

$sshArgs = @(
  "-i", $SshKeyPath,
  "-p", $SshPort,
  "-o", "StrictHostKeyChecking=no",
  "$SshUser@$ServerIP"
)

# Create cleanup script
$cleanupScript = @'
#!/bin/bash
set -euo pipefail

echo "[REMOTE] Starting dropdown cleanup at $(date -Is)"
cd /var/www/backend-staging/current

echo "[REMOTE] Running semantic duplicate cleanup..."
yarn cleanup:dropdown-labels || {
  echo "[REMOTE] ⚠️ Semantic cleanup failed, trying with npx..."
  npx ts-node src/scripts/cleanupSemanticDuplicates.ts
}

echo "[REMOTE] Running exact duplicate cleanup..."
yarn cleanup:dropdowns || {
  echo "[REMOTE] ⚠️ Exact cleanup failed, trying with npx..."
  npx ts-node src/scripts/cleanupDropdownDuplicates.ts
}

echo "[REMOTE] ✅ Cleanup completed at $(date -Is)"

echo "[REMOTE] Restarting PM2 to clear cache..."
if command -v pm2 >/dev/null 2>&1; then
  pm2 restart backend-staging
  sleep 2
  echo "[REMOTE] ✅ PM2 restarted - cache cleared"
else
  echo "[REMOTE] ⚠️ PM2 not found, cache will clear in 10 minutes"
fi
'@

# Write script locally with UTF-8 no BOM
$tempScript = [System.IO.Path]::GetTempFileName() + ".sh"
[System.IO.File]::WriteAllText($tempScript, $cleanupScript, [System.Text.UTF8Encoding]::new($false))

Write-Host "📤 Uploading cleanup script to server..." -ForegroundColor Yellow
scp @sshArgs $tempScript "${SshUser}@${ServerIP}:/tmp/cleanup-dropdowns.sh"

Write-Host "🚀 Executing cleanup on server..." -ForegroundColor Yellow
ssh @sshArgs "chmod +x /tmp/cleanup-dropdowns.sh && sed -i 's/\r$//' /tmp/cleanup-dropdowns.sh && /tmp/cleanup-dropdowns.sh"

# Cleanup local temp file
Remove-Item $tempScript -Force

Write-Host ""
Write-Host "✅ Server cleanup completed!" -ForegroundColor Green
Write-Host ""
Write-Host "🔄 Note: You may need to clear the frontend cache or do a hard refresh (Ctrl+F5)" -ForegroundColor Cyan
Write-Host ""

