# Deployment Configuration Validator
# This script validates that all configuration files are properly set up for deployment

$ErrorActionPreference = "Continue"
$script:hasErrors = $false

function Show-Success {
    param([string]$message)
    Write-Host "[OK] $message" -ForegroundColor Green
}

function Show-Failure {
    param([string]$message)
    Write-Host "[ERROR] $message" -ForegroundColor Red
    $script:hasErrors = $true
}

function Show-Warning {
    param([string]$message)
    Write-Host "[WARN] $message" -ForegroundColor Yellow
}

function Show-Info {
    param([string]$message)
    Write-Host "[INFO] $message" -ForegroundColor Cyan
}

Write-Host "`n=====================================" -ForegroundColor Cyan
Write-Host "Deployment Configuration Validator" -ForegroundColor Cyan
Write-Host "=====================================`n" -ForegroundColor Cyan

# Check 1: Verify .yarnrc.yml exists and has correct content
Show-Info "Checking .yarnrc.yml configuration..."
if (Test-Path ".yarnrc.yml") {
    $yarnrcBytes = [System.IO.File]::ReadAllBytes(".yarnrc.yml")
    
    # Check for BOM
    if ($yarnrcBytes.Length -ge 3 -and $yarnrcBytes[0] -eq 0xEF -and $yarnrcBytes[1] -eq 0xBB -and $yarnrcBytes[2] -eq 0xBF) {
        Show-Failure ".yarnrc.yml contains UTF-8 BOM (will break Yarn)"
        Show-Info "   Fix: Recreate file with UTF-8 encoding without BOM"
    } else {
        Show-Success ".yarnrc.yml has correct encoding (no BOM)"
    }
    
    # Check content
    $yarnrcContent = Get-Content ".yarnrc.yml" -Raw
    if ($yarnrcContent -match "nodeLinker:\s*node-modules") {
        Show-Success ".yarnrc.yml specifies nodeLinker: node-modules"
    } else {
        Show-Failure ".yarnrc.yml does not specify nodeLinker: node-modules"
    }
} else {
    Show-Warning ".yarnrc.yml not found (will be created during deployment)"
}

# Check 2: Verify ecosystem.config.js
Show-Info "`nChecking ecosystem.config.js configuration..."
if (Test-Path "ecosystem.config.js") {
    $ecosystemContent = Get-Content "ecosystem.config.js" -Raw
    
    # Check for HOST configuration
    if ($ecosystemContent -match "HOST:\s*['\`"]0\.0\.0\.0['\`"]") {
        Show-Success "ecosystem.config.js includes HOST: '0.0.0.0'"
    } else {
        Show-Failure "ecosystem.config.js missing HOST: '0.0.0.0' (server won't be externally accessible)"
    }
    
    # Check for NODE_ENV
    if ($ecosystemContent -match "NODE_ENV:\s*['\`"]production['\`"]") {
        Show-Success "ecosystem.config.js includes NODE_ENV: 'production'"
    } else {
        Show-Warning "ecosystem.config.js missing NODE_ENV: 'production'"
    }
    
    # Check script configuration
    if ($ecosystemContent -match "script:\s*['\`"]node dist/server\.js['\`"]") {
        Show-Success "ecosystem.config.js uses direct node execution"
    } elseif ($ecosystemContent -match "script:\s*['\`"]yarn['\`"]") {
        Show-Failure "ecosystem.config.js uses 'yarn' instead of direct node execution"
    }
} else {
    Show-Warning "ecosystem.config.js not found (will be created during deployment)"
}

# Check 3: Verify deployment script exists
Show-Info "`nChecking deployment script..."
if (Test-Path "deploy-staging.ps1") {
    Show-Success "deploy-staging.ps1 exists"
    
    $deployContent = Get-Content "deploy-staging.ps1" -Raw
    
    # Check for UTF8 without BOM usage
    if ($deployContent -match "\[System\.Text\.UTF8Encoding\]::new\(\`$false\)") {
        Show-Success "deploy-staging.ps1 uses UTF-8 without BOM"
    } else {
        Show-Warning "deploy-staging.ps1 may not be using UTF-8 without BOM"
    }
    
    # Check for line ending fix
    if ($deployContent -match "sed -i") {
        Show-Success "deploy-staging.ps1 includes line ending fix"
    } else {
        Show-Failure "deploy-staging.ps1 missing line ending fix (will fail on Linux)"
    }
    
    # Check for health check
    if ($deployContent -match "healthz") {
        Show-Success "deploy-staging.ps1 includes health check"
    } else {
        Show-Warning "deploy-staging.ps1 may be missing health check verification"
    }
    
    # Check for node_modules verification
    if ($deployContent -match "node_modules") {
        Show-Success "deploy-staging.ps1 includes node_modules verification"
    } else {
        Show-Warning "deploy-staging.ps1 may be missing node_modules verification"
    }
} else {
    Show-Failure "deploy-staging.ps1 not found"
}

# Check 4: Verify .env file exists
Show-Info "`nChecking environment configuration..."
if (Test-Path ".env") {
    Show-Success ".env file exists"
    
    # Check for critical environment variables
    $envContent = Get-Content ".env" -Raw
    
    $requiredVars = @(
        "NODE_ENV",
        "PORT",
        "DB_HOST",
        "DB_USER",
        "DB_PASSWORD",
        "DB_NAME"
    )
    
    foreach ($var in $requiredVars) {
        if ($envContent -match "$var\s*=") {
            Show-Success "   $var is configured"
        } else {
            Show-Warning "   $var may be missing"
        }
    }
} else {
    Show-Failure ".env file not found"
}

# Check 5: Verify dist directory exists (after build)
Show-Info "`nChecking build output..."
if (Test-Path "dist") {
    Show-Success "dist/ directory exists"
    
    if (Test-Path "dist/server.js") {
        Show-Success "dist/server.js exists"
    } else {
        Show-Warning "dist/server.js not found (run 'yarn build' first)"
    }
} else {
    Show-Warning "dist/ directory not found (run 'yarn build' first)"
}

# Check 6: Verify package.json and yarn.lock
Show-Info "`nChecking dependency files..."
if (Test-Path "package.json") {
    Show-Success "package.json exists"
} else {
    Show-Failure "package.json not found"
}

if (Test-Path "yarn.lock") {
    Show-Success "yarn.lock exists"
} else {
    Show-Failure "yarn.lock not found"
}

# Check 7: Verify SSH key exists
Show-Info "`nChecking SSH configuration..."
$sshKeyPath = "$HOME\.ssh\id_ed25519"
if (Test-Path $sshKeyPath) {
    Show-Success "SSH key exists at $sshKeyPath"
} else {
    Show-Warning "SSH key not found at $sshKeyPath"
    Show-Info "   You may need to specify a different key in deploy-staging.ps1"
}

# Check 8: Verify health endpoint exists in code
Show-Info "`nChecking health endpoint implementation..."
if (Test-Path "src/app.ts") {
    $appContent = Get-Content "src/app.ts" -Raw
    if ($appContent -match "/healthz") {
        Show-Success "Health endpoint (/healthz) is implemented"
    } else {
        Show-Warning "Health endpoint (/healthz) may not be implemented"
    }
} elseif (Test-Path "dist/app.js") {
    $appContent = Get-Content "dist/app.js" -Raw
    if ($appContent -match "/healthz") {
        Show-Success "Health endpoint (/healthz) is implemented"
    } else {
        Show-Warning "Health endpoint (/healthz) may not be implemented"
    }
}

# Check 9: Verify Corepack is available
Show-Info "`nChecking Yarn/Corepack availability..."
try {
    $corepackVersion = & corepack --version 2>&1
    Show-Success "Corepack is available: $corepackVersion"
} catch {
    Show-Warning "Corepack not found (install with: npm install -g corepack)"
}

try {
    $yarnVersion = & yarn --version 2>&1
    Show-Success "Yarn is available: $yarnVersion"
} catch {
    Show-Warning "Yarn not found (run: corepack enable)"
}

# Check 10: Verify Node.js version
Show-Info "`nChecking Node.js version..."
try {
    $nodeVersion = & node --version 2>&1
    $versionNumber = $nodeVersion -replace "v", ""
    $majorVersion = [int]($versionNumber.Split('.')[0])
    
    if ($majorVersion -ge 20) {
        Show-Success "Node.js version is compatible: $nodeVersion"
    } else {
        Show-Warning "Node.js version may be too old: $nodeVersion (recommend v20+)"
    }
} catch {
    Show-Failure "Node.js not found"
}

# Summary
Write-Host "`n=====================================" -ForegroundColor Cyan
if ($script:hasErrors) {
    Write-Host "[FAILED] Please fix the errors above before deploying" -ForegroundColor Red
    exit 1
} else {
    Write-Host "[PASSED] Configuration looks good!" -ForegroundColor Green
    Write-Host "`nReady to deploy? Run: .\deploy-staging.ps1" -ForegroundColor Cyan
    exit 0
}
