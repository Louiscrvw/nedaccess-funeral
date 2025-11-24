#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Check current maintenance mode status on the server

.DESCRIPTION
  Connects to the server and checks the actual MAINTENANCE_MODE value and backend status
#>

# Configuration
$sshUser = "deployer"
$sshHost = "102.218.213.61"
$sshKey = "C:\devs\NedAccess\NedAccess\backend\.ssh\nt-admin-key"

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  Checking Maintenance Mode Status" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

$remoteScript = @"
#!/bin/bash
echo "=== .env file check ==="
cd /var/www/backend-staging/current
if [ -f .env ]; then
    echo "Checking .env for MAINTENANCE_MODE:"
    grep -i "MAINTENANCE" .env || echo "MAINTENANCE_MODE not found in .env"
else
    echo ".env file not found!"
fi

echo ""
echo "=== PM2 Status ==="
pm2 describe backend-staging | grep -A 2 "env:"

echo ""
echo "=== Recent Backend Logs (last 15 lines) ==="
pm2 logs backend-staging --lines 15 --nostream | tail -15

echo ""
echo "=== Test API Call ==="
curl -s http://127.0.0.1:4001/healthz | head -20
"@

# Write script to temp file with UTF-8 (no BOM)
$tempScript = [System.IO.Path]::GetTempFileName()
[System.IO.File]::WriteAllText($tempScript, $remoteScript, [System.Text.UTF8Encoding]::new($false))

# Upload and execute
& scp -i $sshKey -o StrictHostKeyChecking=no -o ServerAliveInterval=15 $tempScript "${sshUser}@${sshHost}:/tmp/check-status.sh"
& ssh -i $sshKey -o StrictHostKeyChecking=no -o ServerAliveInterval=15 "${sshUser}@${sshHost}" "chmod +x /tmp/check-status.sh && sed -i 's/\r$//' /tmp/check-status.sh && /tmp/check-status.sh && rm /tmp/check-status.sh"

# Clean up local temp file
Remove-Item $tempScript -Force

Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan

