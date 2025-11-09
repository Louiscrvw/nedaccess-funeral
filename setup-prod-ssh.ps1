# Setup SSH Key for Production Server
# This script helps copy the SSH public key to the production server

$PublicKey = Get-Content "$HOME\.ssh\id_ed25519_prod.pub"
$ProdServer = "nedaccessprodww1@102.218.213.62"

Write-Host "========================================" -ForegroundColor Green
Write-Host "SSH Key Setup for Production" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "Step 1: SSH key has been generated at: $HOME\.ssh\id_ed25519_prod" -ForegroundColor Yellow
Write-Host "Step 2: Public key content:" -ForegroundColor Yellow
Write-Host ""
Write-Host $PublicKey -ForegroundColor Cyan
Write-Host ""
Write-Host "Step 3: Copying public key to production server..." -ForegroundColor Yellow
Write-Host "You will be prompted for the password for: $ProdServer" -ForegroundColor Yellow
Write-Host ""

# Copy the public key to the server (requires password)
$PublicKey | ssh $ProdServer "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "Testing SSH key authentication..." -ForegroundColor Yellow
Write-Host "========================================" -ForegroundColor Green

# Test the connection
ssh -i "$HOME\.ssh\id_ed25519_prod" $ProdServer "echo 'SSH key setup successful!'"

Write-Host ""
Write-Host "You can now connect without password using:" -ForegroundColor Yellow
Write-Host "  ssh -i `$HOME\.ssh\id_ed25519_prod $ProdServer" -ForegroundColor Cyan
Write-Host ""

