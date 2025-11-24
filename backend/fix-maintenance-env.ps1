#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Fix corrupted MAINTENANCE_MODE entries in .env file

.DESCRIPTION
  Removes all MAINTENANCE_MODE entries and adds a single clean one set to false
#>

# Configuration
$sshUser = "deployer"
$sshHost = "102.218.213.61"
$sshKey = "C:\devs\NedAccess\NedAccess\backend\.ssh\nt-admin-key"

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  Fixing .env MAINTENANCE_MODE" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

$remoteScript = @"
#!/bin/bash
set -e

cd /var/www/backend-staging/current

echo "=== Current .env content (MAINTENANCE lines only) ==="
grep -n "MAINTENANCE" .env || echo "No MAINTENANCE entries found"

echo ""
echo "=== Cleaning up .env file ==="

# Remove ALL MAINTENANCE_MODE entries (including corrupted ones)
sed -i '/MAINTENANCE_MODE/d' .env

# Add a single clean entry at the end
echo "" >> .env
echo "# Maintenance mode flag - set to true to show maintenance page to users" >> .env
echo "MAINTENANCE_MODE=false" >> .env

echo "Done! Cleaned up .env file"

echo ""
echo "=== New .env content (MAINTENANCE lines only) ==="
grep -n "MAINTENANCE" .env || echo "No MAINTENANCE entries found"

echo ""
echo "=== Restarting backend ==="
pm2 restart backend-staging

echo ""
echo "Waiting for backend to start..."
sleep 3

echo ""
echo "=== Verification ==="
echo "Health check:"
curl -s http://127.0.0.1:4001/healthz

echo ""
echo ""
echo "PM2 Status:"
pm2 list | grep backend-staging

echo ""
echo "Recent logs:"
pm2 logs backend-staging --lines 5 --nostream
"@

# Write script to temp file with UTF-8 (no BOM)
$tempScript = [System.IO.Path]::GetTempFileName()
[System.IO.File]::WriteAllText($tempScript, $remoteScript, [System.Text.UTF8Encoding]::new($false))

# Upload and execute
Write-Host "Uploading fix script to server..." -ForegroundColor Gray
& scp -i $sshKey -o StrictHostKeyChecking=no -o ServerAliveInterval=15 $tempScript "${sshUser}@${sshHost}:/tmp/fix-env.sh"

Write-Host "Executing on server..." -ForegroundColor Gray
& ssh -i $sshKey -o StrictHostKeyChecking=no -o ServerAliveInterval=15 "${sshUser}@${sshHost}" "chmod +x /tmp/fix-env.sh && sed -i 's/\r$//' /tmp/fix-env.sh && /tmp/fix-env.sh && rm /tmp/fix-env.sh"

# Clean up local temp file
Remove-Item $tempScript -Force

Write-Host ""
Write-Host "✅ Fixed! MAINTENANCE_MODE is now cleanly set to false" -ForegroundColor Green
Write-Host ""
Write-Host "Please try the site again (you may need to clear browser cache):" -ForegroundColor Yellow
Write-Host "  1. Hard refresh: Ctrl + Shift + R (or Cmd + Shift + R on Mac)" -ForegroundColor Cyan
Write-Host "  2. Or try in incognito/private browsing mode" -ForegroundColor Cyan
Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan

