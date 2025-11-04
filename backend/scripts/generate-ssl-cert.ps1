# SSL Certificate Generation Script (PowerShell)
# Generates self-signed SSL certificates for development/testing

param(
    [string]$Domain = "localhost",
    [int]$Days = 365,
    [string]$OutputDir = "./ssl"
)

Write-Host "═══════════════════════════════════════════════════════" -ForegroundColor Green
Write-Host "   SSL Certificate Generator (Self-Signed)" -ForegroundColor Green
Write-Host "═══════════════════════════════════════════════════════" -ForegroundColor Green
Write-Host ""

Write-Host "Configuration:" -ForegroundColor Yellow
Write-Host "  Domain: $Domain"
Write-Host "  Valid for: $Days days"
Write-Host "  Output directory: $OutputDir"
Write-Host ""

# Create output directory
if (-not (Test-Path $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir | Out-Null
}

$certPath = Join-Path $OutputDir "cert.pem"
$keyPath = Join-Path $OutputDir "key.pem"

try {
    # Check if OpenSSL is available
    $opensslPath = (Get-Command openssl -ErrorAction SilentlyContinue).Source
    
    if ($opensslPath) {
        Write-Host "Using OpenSSL..." -ForegroundColor Yellow
        
        # Generate private key
        Write-Host "Generating private key..." -ForegroundColor Yellow
        & openssl genrsa -out $keyPath 2048
        
        # Generate certificate
        Write-Host "Generating self-signed certificate..." -ForegroundColor Yellow
        & openssl req -new -x509 -key $keyPath -out $certPath -days $Days `
            -subj "/C=NA/ST=Khomas/L=Windhoek/O=VerifyToday/CN=$Domain"
        
        Write-Host ""
        Write-Host "✅ SSL certificates generated successfully!" -ForegroundColor Green
    }
    else {
        Write-Host "OpenSSL not found. Using PowerShell native certificate generation..." -ForegroundColor Yellow
        
        # Create certificate using PowerShell
        $cert = New-SelfSignedCertificate `
            -DnsName $Domain, "localhost", "127.0.0.1" `
            -CertStoreLocation "cert:\CurrentUser\My" `
            -KeyAlgorithm RSA `
            -KeyLength 2048 `
            -NotAfter (Get-Date).AddDays($Days) `
            -KeyUsage DigitalSignature, KeyEncipherment `
            -KeyExportPolicy Exportable
        
        # Export certificate
        $certBytes = $cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert)
        [System.IO.File]::WriteAllBytes($certPath, $certBytes)
        
        # Export private key (requires password for PFX, then extract key)
        $pwd = ConvertTo-SecureString -String "temp" -Force -AsPlainText
        $pfxPath = Join-Path $OutputDir "temp.pfx"
        Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $pwd | Out-Null
        
        # Use OpenSSL to extract key from PFX if available, otherwise note manual step
        if ($opensslPath) {
            & openssl pkcs12 -in $pfxPath -nocerts -out $keyPath -nodes -password pass:temp
            Remove-Item $pfxPath
        }
        else {
            Write-Host ""
            Write-Host "⚠️  Manual step required:" -ForegroundColor Yellow
            Write-Host "   Install OpenSSL to extract the private key, or use the PFX file:" -ForegroundColor Yellow
            Write-Host "   PFX file: $pfxPath (password: temp)" -ForegroundColor Yellow
        }
        
        # Remove from store
        Remove-Item "cert:\CurrentUser\My\$($cert.Thumbprint)"
        
        Write-Host ""
        Write-Host "✅ SSL certificate generated successfully!" -ForegroundColor Green
    }
    
    Write-Host ""
    Write-Host "Files created:" -ForegroundColor Yellow
    Write-Host "  Private Key: $keyPath"
    Write-Host "  Certificate: $certPath"
    Write-Host ""
    Write-Host "Update your .env file:" -ForegroundColor Yellow
    Write-Host "  USE_HTTPS=true"
    Write-Host "  SSL_KEY_PATH=$keyPath"
    Write-Host "  SSL_CERT_PATH=$certPath"
    Write-Host ""
    Write-Host "⚠️  WARNING: Self-signed certificates are for development only!" -ForegroundColor Red
    Write-Host "   Use Let's Encrypt for production." -ForegroundColor Red
    Write-Host ""
    
} catch {
    Write-Host ""
    Write-Host "❌ Error generating certificate: $_" -ForegroundColor Red
    exit 1
}

