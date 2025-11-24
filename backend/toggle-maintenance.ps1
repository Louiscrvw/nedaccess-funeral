#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Toggle maintenance mode on the staging server

.DESCRIPTION
  Enables or disables maintenance mode by updating the MAINTENANCE_MODE environment variable
  and restarting the backend service.

.PARAMETER Mode
  'enable' to turn on maintenance mode, 'disable' to turn it off

.EXAMPLE
  .\toggle-maintenance.ps1 enable
  .\toggle-maintenance.ps1 disable
#>

param(
    [Parameter(Mandatory=$true)]
    [ValidateSet('enable', 'disable')]
    [string]$Mode
)

# Configuration
$sshUser = "deployer"
$sshHost = "102.218.213.61"
$sshKey = "C:\devs\NedAccess\NedAccess\backend\.ssh\nt-admin-key"
$backendPath = "/var/www/backend-staging/current"

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  Maintenance Mode Toggle - Staging" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

if ($Mode -eq 'enable') {
    Write-Host "Enabling maintenance mode..." -ForegroundColor Yellow
    
    # Create remote script to enable maintenance
    $remoteScript = @"
#!/bin/bash
set -e

cd $backendPath

# Check if MAINTENANCE_MODE already exists in .env
if grep -q "^MAINTENANCE_MODE=" .env 2>/dev/null; then
    # Update existing line
    sed -i 's/^MAINTENANCE_MODE=.*/MAINTENANCE_MODE=true/' .env
    echo "Updated existing MAINTENANCE_MODE to true"
else
    # Add new line
    echo "MAINTENANCE_MODE=true" >> .env
    echo "Added MAINTENANCE_MODE=true to .env"
fi

# Restart backend
echo "Restarting backend..."
pm2 restart backend-staging

# Wait a moment for restart
sleep 3

# Show status
echo ""
echo "Current .env MAINTENANCE_MODE:"
grep "MAINTENANCE_MODE" .env || echo "Not found in .env"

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
    Write-Host "Uploading script to server..." -ForegroundColor Gray
    & scp -i $sshKey -o StrictHostKeyChecking=no -o ServerAliveInterval=15 $tempScript "${sshUser}@${sshHost}:/tmp/enable-maintenance.sh"
    
    Write-Host "Executing on server..." -ForegroundColor Gray
    & ssh -i $sshKey -o StrictHostKeyChecking=no -o ServerAliveInterval=15 "${sshUser}@${sshHost}" "chmod +x /tmp/enable-maintenance.sh && sed -i 's/\r$//' /tmp/enable-maintenance.sh && /tmp/enable-maintenance.sh && rm /tmp/enable-maintenance.sh"
    
    # Clean up local temp file
    Remove-Item $tempScript -Force
    
    Write-Host ""
    Write-Host "✅ Maintenance mode ENABLED" -ForegroundColor Green
    Write-Host ""
    Write-Host "Users will see the maintenance page at:" -ForegroundColor Yellow
    Write-Host "  https://nedaccess.today-ww.net/maintenance" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Admins can still access the system by logging in." -ForegroundColor Gray
    
} else {
    Write-Host "Disabling maintenance mode..." -ForegroundColor Yellow
    
    # Create remote script to disable maintenance
    $remoteScript = @"
#!/bin/bash
set -e

cd $backendPath

# Remove or comment out MAINTENANCE_MODE
if grep -q "^MAINTENANCE_MODE=" .env 2>/dev/null; then
    # Set to false instead of removing (safer)
    sed -i 's/^MAINTENANCE_MODE=.*/MAINTENANCE_MODE=false/' .env
    echo "Set MAINTENANCE_MODE to false"
else
    echo "MAINTENANCE_MODE not found in .env (already disabled)"
fi

# Restart backend
echo "Restarting backend..."
pm2 restart backend-staging

# Wait a moment for restart
sleep 3

# Show status
echo ""
echo "Current .env MAINTENANCE_MODE:"
grep "MAINTENANCE_MODE" .env || echo "Not found in .env"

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
    Write-Host "Uploading script to server..." -ForegroundColor Gray
    & scp -i $sshKey -o StrictHostKeyChecking=no -o ServerAliveInterval=15 $tempScript "${sshUser}@${sshHost}:/tmp/disable-maintenance.sh"
    
    Write-Host "Executing on server..." -ForegroundColor Gray
    & ssh -i $sshKey -o StrictHostKeyChecking=no -o ServerAliveInterval=15 "${sshUser}@${sshHost}" "chmod +x /tmp/disable-maintenance.sh && sed -i 's/\r$//' /tmp/disable-maintenance.sh && /tmp/disable-maintenance.sh && rm /tmp/disable-maintenance.sh"
    
    # Clean up local temp file
    Remove-Item $tempScript -Force
    
    Write-Host ""
    Write-Host "✅ Maintenance mode DISABLED" -ForegroundColor Green
    Write-Host ""
    Write-Host "Site is now accessible to all users at:" -ForegroundColor Yellow
    Write-Host "  https://nedaccess.today-ww.net" -ForegroundColor Cyan
}

Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  Done!" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan

