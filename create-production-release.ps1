# Create Production Release Tag
# Usage: .\create-production-release.ps1 -Version "v1.0.0"

param(
    [Parameter(Mandatory=$true)]
    [string]$Version
)

Write-Host "========================================" -ForegroundColor Green
Write-Host "Creating Production Release: $Version" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host ""

# Check if we're in a git repository
if (-not (Test-Path ".git")) {
    Write-Host "❌ Error: Not in a git repository" -ForegroundColor Red
    Write-Host "Please run this script from the NedAccess repository root" -ForegroundColor Yellow
    exit 1
}

# Get current branch
$CurrentBranch = git rev-parse --abbrev-ref HEAD
Write-Host "Current branch: $CurrentBranch" -ForegroundColor Yellow

# Check if we should switch to staging
if ($CurrentBranch -ne "staging") {
    Write-Host "Switching to staging branch..." -ForegroundColor Yellow
    git checkout staging
    
    if ($LASTEXITCODE -ne 0) {
        Write-Host "❌ Error: Failed to checkout staging branch" -ForegroundColor Red
        exit 1
    }
}

# Pull latest from staging
Write-Host "Pulling latest from staging..." -ForegroundColor Yellow
git pull origin staging

if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Error: Failed to pull from staging" -ForegroundColor Red
    exit 1
}

# Check if tag already exists
$TagExists = git tag -l $Version
if ($TagExists) {
    Write-Host "❌ Error: Tag $Version already exists" -ForegroundColor Red
    Write-Host "Existing tags:" -ForegroundColor Yellow
    git tag -l --sort=-v:refname | Select-Object -First 10
    exit 1
}

# Get current commit info
$CurrentCommit = git rev-parse --short HEAD
$CommitMessage = git log -1 --pretty=%B

Write-Host ""
Write-Host "Creating tag for commit:" -ForegroundColor Yellow
Write-Host "  Commit: $CurrentCommit" -ForegroundColor Cyan
Write-Host "  Message: $CommitMessage" -ForegroundColor Cyan
Write-Host ""

# Create annotated tag
Write-Host "Creating annotated tag: $Version..." -ForegroundColor Yellow
git tag -a "$Version" -m "Production release $Version"

if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Error: Failed to create tag" -ForegroundColor Red
    exit 1
}

# Push tag to remote
Write-Host "Pushing tag to remote..." -ForegroundColor Yellow
git push origin "$Version"

if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Error: Failed to push tag" -ForegroundColor Red
    Write-Host "Tag was created locally but not pushed. You can push it manually with:" -ForegroundColor Yellow
    Write-Host "  git push origin $Version" -ForegroundColor Cyan
    exit 1
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "✓ Tag $Version created and pushed successfully!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "To deploy to production, SSH into prod server and run:" -ForegroundColor Yellow
Write-Host "  ssh -i `$HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62" -ForegroundColor Cyan
Write-Host "  /var/www/nedaccess.today.com.na/deploy-production.sh $Version" -ForegroundColor Cyan
Write-Host ""
Write-Host "Or use the quick deploy command:" -ForegroundColor Yellow
Write-Host "  ssh -i `$HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62 '/var/www/nedaccess.today.com.na/deploy-production.sh $Version'" -ForegroundColor Cyan
Write-Host ""


