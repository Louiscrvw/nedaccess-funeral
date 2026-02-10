# Infrastructure Security

## Overview

NedAccess infrastructure security covers network security, server hardening, nginx configuration, PM2 process management, and deployment security. This document outlines all infrastructure-level security measures.

## Table of Contents

1. [Network Security](#network-security)
2. [Server Hardening](#server-hardening)
3. [Nginx Configuration](#nginx-configuration)
4. [PM2 Process Management](#pm2-process-management)
5. [Database Security](#database-security)
6. [Deployment Security](#deployment-security)
7. [Backup & Disaster Recovery](#backup--disaster-recovery)

---

## Network Security

### VPN Access

**WireGuard VPN**:
- Required for SSH access to staging/production servers
- IP Address: `102.218.213.61`
- Port: `51820` (default WireGuard)
- Protocol: UDP

**Benefits**:
- Hides SSH port from public internet
- Encrypted tunnel for all traffic
- Modern, fast VPN protocol
- Minimal attack surface

**Configuration**:
```
[Interface]
PrivateKey = <client-private-key>
Address = 10.0.0.2/24
DNS = 1.1.1.1

[Peer]
PublicKey = <server-public-key>
Endpoint = 102.218.213.61:51820
AllowedIPs = 10.0.0.0/24, 192.168.1.0/24
PersistentKeepalive = 25
```

### SSH Configuration

**Server**: `nedaccess.today-ww.net`  
**User**: `deployer`  
**Port**: `22`  
**Authentication**: SSH key only (no passwords)

**SSH Hardening** (`/etc/ssh/sshd_config`):
```
# Disable root login
PermitRootLogin no

# Key-only authentication
PasswordAuthentication no
PubkeyAuthentication yes
ChallengeResponseAuthentication no

# Disable empty passwords
PermitEmptyPasswords no

# Disable X11 forwarding (not needed)
X11Forwarding no

# Limit SSH protocol
Protocol 2

# Allowed users
AllowUsers deployer

# Idle timeout
ClientAliveInterval 300
ClientAliveCountMax 2

# Max authentication attempts
MaxAuthTries 3

# Strong ciphers only
Ciphers aes256-gcm@openssh.com,aes128-gcm@openssh.com
MACs hmac-sha2-512-etm@openssh.com,hmac-sha2-256-etm@openssh.com
KexAlgorithms curve25519-sha256,curve25519-sha256@libssh.org
```

**SSH Key Generation**:
```bash
# Ed25519 (recommended - modern, fast, secure)
ssh-keygen -t ed25519 -C "your-email@example.com"

# RSA (legacy compatibility)
ssh-keygen -t rsa -b 4096 -C "your-email@example.com"
```

**SSH Key Permissions**:
```bash
chmod 700 ~/.ssh
chmod 600 ~/.ssh/id_ed25519
chmod 644 ~/.ssh/id_ed25519.pub
chmod 600 ~/.ssh/authorized_keys
```

### Firewall Configuration

**UFW (Uncomplicated Firewall)**:
```bash
# Default policies
ufw default deny incoming
ufw default allow outgoing

# SSH (via VPN only - public SSH blocked)
ufw allow from 10.0.0.0/24 to any port 22

# HTTP/HTTPS (public)
ufw allow 80/tcp
ufw allow 443/tcp

# WireGuard VPN
ufw allow 51820/udp

# Enable firewall
ufw enable
```

**Internal Services** (not exposed publicly):
```
Backend API: 127.0.0.1:4001
Frontend: 127.0.0.1:3000
Database: 127.0.0.1:1433
```

### IP Whitelisting

**Corporate Network**:
```
163.201.226.52  # Nedbank corporate IP
```

**Rate Limiting Exception**:
```typescript
const whitelist = ['163.201.226.52'];

if (whitelist.includes(req.ip)) {
  return next(); // Skip rate limiting
}
```

### DDoS Protection

**Cloudflare** (if enabled):
- DNS management
- DDoS mitigation
- SSL/TLS termination
- CDN for static assets
- Rate limiting at edge
- Bot protection

**Nginx Rate Limiting**:
```nginx
limit_req_zone $binary_remote_addr zone=general_limit:10m rate=60r/m;

server {
  location /api/ {
    limit_req zone=general_limit burst=10 nodelay;
  }
}
```

---

## Server Hardening

### Operating System

**Ubuntu Server 22.04 LTS**:
- Long-term support (5 years)
- Regular security updates
- Well-documented
- Wide software support

### Automatic Security Updates

```bash
# Install unattended-upgrades
sudo apt install unattended-upgrades

# Configure
sudo dpkg-reconfigure -plow unattended-upgrades

# /etc/apt/apt.conf.d/50unattended-upgrades
Unattended-Upgrade::Allowed-Origins {
    "${distro_id}:${distro_codename}-security";
};
Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Mail "admin@nedaccess.today.com.na";
```

### User Management

**Principle of Least Privilege**:
```bash
# Deployer user (non-root)
sudo adduser deployer

# Add to necessary groups
sudo usermod -aG www-data deployer

# Disable root login
sudo passwd -l root
```

**Sudo Access** (limited):
```bash
# /etc/sudoers.d/deployer
deployer ALL=(ALL) NOPASSWD: /bin/systemctl restart nginx
deployer ALL=(ALL) NOPASSWD: /usr/bin/pm2 *
```

### File Permissions

**Application Files**:
```bash
# Application directory
sudo chown -R deployer:www-data /var/www/
sudo chmod -R 755 /var/www/

# Sensitive files
sudo chmod 600 /var/www/backend-staging/current/.env
sudo chmod 600 ~/.ssh/authorized_keys
```

**Log Files**:
```bash
sudo chown -R deployer:deployer /var/log/nedaccess/
sudo chmod -R 640 /var/log/nedaccess/
```

### Disable Unnecessary Services

```bash
# List running services
systemctl list-units --type=service --state=running

# Disable unnecessary services
sudo systemctl disable bluetooth.service
sudo systemctl disable cups.service
sudo systemctl disable avahi-daemon.service
```

### Fail2Ban

**Purpose**: Automatically ban IPs after failed login attempts

```bash
# Install
sudo apt install fail2ban

# Configure
sudo cp /etc/fail2ban/jail.conf /etc/fail2ban/jail.local

# /etc/fail2ban/jail.local
[sshd]
enabled = true
port = 22
filter = sshd
logpath = /var/log/auth.log
maxretry = 3
bantime = 3600
findtime = 600

[nginx-limit-req]
enabled = true
filter = nginx-limit-req
logpath = /var/log/nginx/error.log
maxretry = 5
bantime = 3600

# Start service
sudo systemctl enable fail2ban
sudo systemctl start fail2ban
```

---

## Nginx Configuration

### SSL/TLS Setup

**Location**: `/etc/nginx/sites-available/nedaccess.conf`

```nginx
server {
  listen 80;
  server_name nedaccess.today.com.na;
  
  # Redirect HTTP to HTTPS
  return 301 https://$server_name$request_uri;
}

server {
  listen 443 ssl http2;
  server_name nedaccess.today.com.na;
  
  # SSL Certificate
  ssl_certificate /etc/ssl/certs/nedaccess.crt;
  ssl_certificate_key /etc/ssl/private/nedaccess.key;
  ssl_trusted_certificate /etc/ssl/certs/ca-bundle.crt;
  
  # SSL Protocols
  ssl_protocols TLSv1.2 TLSv1.3;
  ssl_prefer_server_ciphers on;
  
  # Strong Ciphers (Mozilla Intermediate)
  ssl_ciphers 'ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305:DHE-RSA-AES128-GCM-SHA256:DHE-RSA-AES256-GCM-SHA384';
  
  # SSL Session Cache
  ssl_session_cache shared:SSL:10m;
  ssl_session_timeout 10m;
  ssl_session_tickets off;
  
  # OCSP Stapling
  ssl_stapling on;
  ssl_stapling_verify on;
  resolver 1.1.1.1 8.8.8.8 valid=300s;
  resolver_timeout 5s;
  
  # Security Headers
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;
  add_header X-Frame-Options "DENY" always;
  add_header X-Content-Type-Options "nosniff" always;
  add_header X-XSS-Protection "1; mode=block" always;
  add_header Referrer-Policy "strict-origin-when-cross-origin" always;
  
  # ... backend proxy config
}
```

### Backend Proxy

```nginx
location /api/ {
  # Rate limiting
  limit_req zone=general_limit burst=10 nodelay;
  
  # Request size limit
  client_max_body_size 25M;
  
  # Proxy to backend
  proxy_pass http://127.0.0.1:4001/;
  
  # Proxy headers
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  
  # Timeouts
  proxy_connect_timeout 60s;
  proxy_send_timeout 60s;
  proxy_read_timeout 60s;
  
  # Buffering
  proxy_buffering off;
  proxy_request_buffering off;
}
```

### Static Files

```nginx
location / {
  root /var/www/frontend-staging-static;
  try_files $uri $uri/ /index.html;
  
  # Cache static assets
  location ~* \.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot)$ {
    expires 1y;
    add_header Cache-Control "public, immutable";
  }
  
  # No cache for HTML
  location ~* \.html$ {
    add_header Cache-Control "no-cache, no-store, must-revalidate";
  }
}
```

### Security Best Practices

```nginx
# Hide nginx version
server_tokens off;

# Prevent clickjacking
add_header X-Frame-Options "DENY" always;

# Prevent MIME sniffing
add_header X-Content-Type-Options "nosniff" always;

# Enable XSS filter
add_header X-XSS-Protection "1; mode=block" always;

# Referrer policy
add_header Referrer-Policy "strict-origin-when-cross-origin" always;

# Buffer overflow protection
client_body_buffer_size 1k;
client_header_buffer_size 1k;
client_max_body_size 25m;
large_client_header_buffers 2 1k;

# Timeout protection
client_body_timeout 10;
client_header_timeout 10;
keepalive_timeout 5 5;
send_timeout 10;

# Limit connections
limit_conn_zone $binary_remote_addr zone=addr:10m;
limit_conn addr 10;
```

---

## PM2 Process Management

### PM2 Configuration

**Location**: `backend/ecosystem.config.js`

```javascript
module.exports = {
  apps: [
    {
      name: 'backend-staging',
      script: './dist/server.js',
      cwd: '/var/www/backend-staging/current',
      instances: 2,
      exec_mode: 'cluster',
      env: {
        NODE_ENV: 'production',
        HOST: '0.0.0.0',
        PORT: 4001
      },
      error_file: '/home/deployer/.pm2/logs/backend-staging-error.log',
      out_file: '/home/deployer/.pm2/logs/backend-staging-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true,
      max_memory_restart: '500M',
      min_uptime: '10s',
      max_restarts: 10,
      autorestart: true,
      watch: false
    },
    {
      name: 'frontend-staging',
      script: 'serve',
      args: '-s dist -l 3000',
      cwd: '/var/www/frontend-staging/current',
      env: {
        NODE_ENV: 'production'
      }
    },
    {
      name: 'kyc-worker-staging',
      script: './dist/workers/kycWorker.js',
      cwd: '/var/www/backend-staging/current',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production'
      },
      max_memory_restart: '300M'
    },
    {
      name: 'textract-worker-staging',
      script: './dist/workers/textractWorker.js',
      cwd: '/var/www/backend-staging/current',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production'
      },
      max_memory_restart: '300M'
    }
  ]
};
```

### Process Isolation

**Benefits**:
- Backend crash doesn't affect frontend
- Worker failures don't affect API
- Independent restart policies
- Separate log files

### Cluster Mode

```javascript
instances: 2,
exec_mode: 'cluster'
```

**Benefits**:
- Load balancing across CPU cores
- Zero-downtime reloads
- Automatic restart on crash
- Better resource utilization

### Memory Limits

```javascript
max_memory_restart: '500M'
```

- Automatic restart if memory exceeds limit
- Prevents memory leaks from crashing server
- Forces graceful restart

### Monitoring

```bash
# Status check
pm2 status

# Logs
pm2 logs backend-staging
pm2 logs backend-staging --err --lines 50

# Monitoring
pm2 monit

# Process info
pm2 describe backend-staging

# Restart
pm2 restart backend-staging
pm2 reload backend-staging  # Zero-downtime

# Save configuration
pm2 save

# Startup script (auto-start on boot)
pm2 startup
```

### Log Rotation

```bash
# Install PM2 log rotate
pm2 install pm2-logrotate

# Configure
pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 30
pm2 set pm2-logrotate:compress true
```

---

## Database Security

### Connection Security

**TLS Encryption**:
```typescript
{
  type: 'mssql',
  host: process.env.OPS_DB_HOST,
  port: parseInt(process.env.OPS_DB_PORT || '1433'),
  username: process.env.OPS_DB_USER,
  password: process.env.OPS_DB_PASSWORD,
  database: process.env.OPS_DB_NAME,
  extra: {
    options: {
      encrypt: true,                    // Enable TLS
      trustServerCertificate: false,    // Validate cert (production)
      enableArithAbort: true
    }
  }
}
```

### Access Control

**Database User Permissions**:
```sql
-- Application user (limited permissions)
CREATE LOGIN nedaccess_app WITH PASSWORD = '<strong-password>';
CREATE USER nedaccess_app FOR LOGIN nedaccess_app;

-- Grant necessary permissions only
GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::dbo TO nedaccess_app;
DENY ALTER, DROP ON SCHEMA::dbo TO nedaccess_app;

-- Admin user (full permissions)
CREATE LOGIN nedaccess_admin WITH PASSWORD = '<strong-password>';
CREATE USER nedaccess_admin FOR LOGIN nedaccess_admin;
GRANT CONTROL ON DATABASE::NedAccessDB TO nedaccess_admin;
```

### IP Whitelisting

```sql
-- SQL Server Firewall Rules
EXEC sp_set_firewall_rule 
  @name = 'NedAccess_Application_Server',
  @start_ip_address = '102.218.213.61',
  @end_ip_address = '102.218.213.61';
```

### Backup Strategy

**Automated Backups**:
```sql
-- Full backup daily
BACKUP DATABASE NedAccessDB
TO DISK = '/backups/nedaccess_full_$(Date).bak'
WITH FORMAT, COMPRESSION, STATS = 10;

-- Transaction log backup hourly
BACKUP LOG NedAccessDB
TO DISK = '/backups/nedaccess_log_$(Time).trn'
WITH COMPRESSION, STATS = 10;
```

**Retention**:
- Full backups: 30 days
- Transaction logs: 7 days
- Off-site replication: S3 or Azure Blob Storage

---

## Deployment Security

### CI/CD Security

**GitHub Actions** (if used):
```yaml
# .github/workflows/deploy.yml
name: Deploy to Staging

on:
  push:
    branches: [staging]

jobs:
  deploy:
    runs-on: ubuntu-latest
    
    steps:
      - uses: actions/checkout@v2
      
      - name: Setup SSH key
        uses: webfactory/ssh-agent@v0.5.4
        with:
          ssh-private-key: ${{ secrets.DEPLOY_SSH_KEY }}
      
      - name: Deploy
        run: |
          ssh deployer@nedaccess.today-ww.net './deploy.sh'
```

**Secrets Management**:
- Never commit secrets to repository
- Use GitHub Secrets or environment variables
- Rotate credentials regularly

### Deployment Script Security

**Location**: `backend/deploy-staging.ps1`

```powershell
# BOM-free UTF-8 encoding
[System.IO.File]::WriteAllText(
  'ecosystem.config.js',
  $content,
  [System.Text.UTF8Encoding]::new($false)
)

# Fix line endings
ssh deployer@nedaccess.today-ww.net "dos2unix deploy.sh"

# Verify checksums
$localChecksum = (Get-FileHash build.tgz).Hash
$remoteChecksum = ssh deployer@nedaccess.today-ww.net "sha256sum build.tgz | cut -d' ' -f1"

if ($localChecksum -ne $remoteChecksum) {
  throw "Checksum mismatch - deployment aborted"
}
```

### Environment Variables

**Security**:
- Store in `.env` files (never commit)
- Use environment-specific files
- Restrict file permissions: `chmod 600 .env`
- Validate on startup

**Required Variables**:
```bash
# Database
OPS_DB_HOST=<hostname>
OPS_DB_USER=nedaccess_app
OPS_DB_PASSWORD=<strong-password>
OPS_DB_ENCRYPT=true

# JWT
JWT_SECRET=<min-32-chars-random>
REFRESH_TOKEN_SECRET=<min-32-chars-random>

# Encryption
SECRETS_ENC_KEY=<random-string>
FILE_PATH_ENC_KEY=<random-string>
```

### Rollback Strategy

```bash
# List releases
ls -lt /var/www/backend-staging/releases/

# Rollback to previous release
cd /var/www/backend-staging
rm -f current
ln -s releases/20260205120000 current
pm2 restart backend-staging
```

---

## Backup & Disaster Recovery

### Backup Strategy

**Database Backups**:
- Full: Daily at 2 AM
- Differential: Every 6 hours
- Transaction log: Hourly
- Retention: 30 days on-site, 90 days off-site

**Application Backups**:
- Code: Git repository (GitHub)
- Configuration: Encrypted backup to S3
- Documents: Database BLOBs (included in DB backup)

**Testing**:
- Monthly restore tests
- Document restore procedures
- Verify backup integrity

### Disaster Recovery Plan

**RTO (Recovery Time Objective)**: 4 hours  
**RPO (Recovery Point Objective)**: 1 hour

**Recovery Steps**:
1. Provision new server
2. Install dependencies (Node, nginx, PM2)
3. Restore database from latest backup
4. Deploy application code
5. Restore configuration files
6. Start services
7. Verify functionality
8. Update DNS if needed

---

## Infrastructure Security Checklist

- [x] VPN required for SSH access
- [x] SSH key-only authentication
- [x] Firewall configured (UFW)
- [x] Fail2Ban enabled
- [x] Automatic security updates
- [x] Nginx hardening (TLS 1.2+, strong ciphers)
- [x] PM2 process isolation
- [x] Database TLS encryption
- [x] Database access control
- [x] Regular backups (tested)
- [x] Disaster recovery plan
- [x] Log rotation configured
- [x] Intrusion detection (Fail2Ban)
- [x] Security headers (nginx)
- [x] Rate limiting (nginx + application)

---

**Last Updated**: February 6, 2026  
**Next Review**: May 6, 2026  
**Document Owner**: Security Team
