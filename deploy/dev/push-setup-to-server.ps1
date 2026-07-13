# Pushes the deploy/dev/ folder to the Ubuntu dev machine over scp and runs
# the bootstrap script there - no git/GitHub access needed on that machine at
# all, same as deploy-staging.ps1 never needs git on the staging server.
#
# Run this ONCE from Windows (PowerShell), from this directory:
#   cd deploy\dev
#   .\push-setup-to-server.ps1

$ServerIP   = "192.168.1.84"
$SshUser    = "crvw-ai"
$SshPort    = 22
$SshKeyPath = "$HOME\.ssh\id_ed25519"

$ScriptDir = $PSScriptRoot
Set-Location $ScriptDir

$sshExe  = "ssh"
$sshArgs = @("-i", $SshKeyPath, "-p", $SshPort, "-o", "StrictHostKeyChecking=no", "$SshUser@$ServerIP")

Write-Host "Creating ~/nedaccess-setup on the dev box..." -ForegroundColor Green
& $sshExe @sshArgs "mkdir -p ~/nedaccess-setup"

Write-Host "Copying setup files..." -ForegroundColor Green
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no `
  (Join-Path $ScriptDir "setup-dev-server.sh") `
  (Join-Path $ScriptDir "docker-compose.dev.yml") `
  (Join-Path $ScriptDir "init-databases.sql") `
  (Join-Path $ScriptDir "nginx-nedaccess-dev.conf") `
  "$SshUser@$ServerIP`:~/nedaccess-setup/"

Write-Host "Running setup-dev-server.sh on the dev box..." -ForegroundColor Green
Write-Host "(this uses 'sudo' a lot - you'll be prompted for the crvw-ai account password)" -ForegroundColor Yellow
# -t allocates a pseudo-terminal so sudo can actually prompt for/read the password;
# without it, every sudo call in the script fails immediately with "no tty present".
# (-t must come before the destination, so this is a separate arg list from $sshArgs.)
$sshArgsInteractive = @("-i", $SshKeyPath, "-p", $SshPort, "-o", "StrictHostKeyChecking=no", "-t", "$SshUser@$ServerIP")
& $sshExe @sshArgsInteractive "chmod +x ~/nedaccess-setup/setup-dev-server.sh && cd ~/nedaccess-setup && ./setup-dev-server.sh"

Write-Host "Done. Next: create /var/www/backend-dev/shared/.env on the dev box, then run backend/deploy-dev.ps1 and frontend/deploy-dev.ps1 from Windows." -ForegroundColor Cyan
