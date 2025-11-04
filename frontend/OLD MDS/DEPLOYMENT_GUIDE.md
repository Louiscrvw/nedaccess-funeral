# 🚀 Frontend Deployment Guide for Staging Server

This guide provides instructions for deploying the NedAccess Frontend to the staging server using the automated PowerShell deployment script.

## 📋 Prerequisites

### Local Development Machine
- **PowerShell** (Windows)
- **SSH client** with key-based authentication
- **Yarn** (Berry) package manager
- **Node.js** (v20+)
- **Git** for version control

### Staging Server Requirements
- **Linux server** with SSH access
- **Node.js** (v20+) installed
- **PM2** process manager installed
- **Yarn** (Berry) package manager
- **SSH key** configured for passwordless access
- **WireGuard VPN** or direct network access to server

## 🏗️ Server Setup

### 1. Create Deployment Directory Structure
```bash
# SSH into your staging server
ssh deployer@your-server-ip

# Create the deployment directory structure
sudo mkdir -p /var/www/frontend-staging/{current,releases,uploads}
sudo chown -R deployer:deployer /var/www/frontend-staging
sudo chmod -R 755 /var/www/frontend-staging

# Verify structure
ls -la /var/www/frontend-staging/
# Should show: current, releases, uploads directories
```

### 2. Install Required Software on Server
```bash
# Install Node.js (if not already installed)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# Install PM2 globally
sudo npm install -g pm2

# Enable PM2 startup
pm2 startup
# Follow the instructions provided by PM2

# Install Yarn (Berry) via Corepack
corepack enable
corepack prepare yarn@4.10.3 --activate
```

### 3. Configure SSH Key Authentication
```bash
# On your local machine, generate SSH key if you don't have one
ssh-keygen -t ed25519 -C "your-email@example.com"

# Copy public key to server
ssh-copy-id -i ~/.ssh/id_ed25519.pub deployer@your-server-ip

# Test SSH connection
ssh -i ~/.ssh/id_ed25519 deployer@your-server-ip
```

## 🔧 Configuration

### 1. Update Server Configuration
Edit `deploy-staging.ps1` and replace these variables:

```powershell
$ServerIP    = "102.218.213.61"  # Your actual server IP
$SshUser     = "deployer"        # Your SSH username
$SshPort     = 22                # Your SSH port
$SshKeyPath  = "$HOME\.ssh\id_ed25519"  # Path to your private key
```

### 2. Application-Specific Settings
The deployment script is configured for this Vite-based React frontend:

- **Build Output**: `dist/` folder (static files)
- **Server**: Uses `serve` package to serve static files
- **Port**: 3000 (configurable via environment)
- **PM2 Process**: `frontend-staging`

## 🚀 Running the Deployment

### PowerShell (Windows)
```powershell
powershell -ExecutionPolicy Bypass -File .\deploy-staging.ps1
```

## 📦 What Gets Deployed

The deployment script packages and deploys:

1. **Built Application**: `dist/` folder with all static assets
2. **Configuration Files**:
   - `ecosystem.config.js` - PM2 configuration
   - `.yarnrc.yml` - Yarn configuration (node_modules mode)
   - `package.json` & `yarn.lock` - Dependencies
   - `.env` - Environment variables
3. **Server Setup**: Installs `serve` package globally for static file serving

## 🔍 Deployment Process

1. **Local Build**: Runs `yarn build` to create production build
2. **Package**: Creates `build.tgz` with all necessary files
3. **Upload**: Transfers package to server via SCP
4. **Extract**: Creates new release directory and extracts files
5. **Install**: Installs dependencies using Yarn
6. **Serve**: Installs `serve` package globally
7. **Deploy**: Updates PM2 process with new release
8. **Health Check**: Verifies application is running

## 🔍 Troubleshooting

### Common Issues and Solutions

#### 1. SSH Connection Issues
```bash
# Test SSH connection
ssh -i ~/.ssh/id_ed25519 deployer@your-server-ip

# Check SSH key permissions
chmod 600 ~/.ssh/id_ed25519
chmod 644 ~/.ssh/id_ed25519.pub
```

#### 2. Permission Issues on Server
```bash
# Fix ownership of deployment directory
sudo chown -R deployer:deployer /var/www/frontend-staging
sudo chmod -R 755 /var/www/frontend-staging
```

#### 3. PM2 Not Found
```bash
# Install PM2 globally
sudo npm install -g pm2

# Add to PATH
echo 'export PATH=$PATH:/usr/local/bin' >> ~/.bashrc
source ~/.bashrc
```

#### 4. Serve Package Issues
The script automatically installs `serve` globally, but if it fails:
```bash
# Manual install on server
npm install -g serve
# or
yarn global add serve
```

#### 5. Health Check Failing
The health check tests `http://127.0.0.1:3000/`. If it fails:
- Check PM2 logs: `pm2 logs frontend-staging`
- Verify port 3000 is not in use
- Check if `serve` is working: `serve -s dist -l 3000`

## 📊 Monitoring and Maintenance

### Check Application Status
```bash
# SSH into server
ssh deployer@your-server-ip

# Check PM2 status
pm2 status

# View logs
pm2 logs frontend-staging

# Monitor in real-time
pm2 monit
```

### Rollback Deployment
```bash
# List releases
ls -la /var/www/frontend-staging/releases/

# Rollback to previous release
cd /var/www/frontend-staging
rm -f current
ln -s releases/PREVIOUS_RELEASE_DIR current
pm2 restart frontend-staging
```

### Clean Up Old Releases
```bash
# Keep only last 5 releases
cd /var/www/frontend-staging/releases/
ls -t | tail -n +6 | xargs rm -rf
```

## 🔒 Security Considerations

### 1. SSH Key Security
- Use strong SSH keys (ed25519 recommended)
- Never commit private keys to version control
- Use different keys for different environments

### 2. Server Security
- Keep server software updated
- Use firewall to restrict access
- Monitor PM2 logs for suspicious activity

### 3. Environment Variables
- Never commit `.env` files to version control
- Use different environment variables for different stages
- Rotate secrets regularly

## 📝 Best Practices

### 1. Version Control
- Commit deployment scripts to your repository
- Tag releases for easy rollback
- Use semantic versioning

### 2. Testing
- Test deployment script on staging before production
- Verify health checks work correctly
- Test rollback procedures

### 3. Documentation
- Keep this guide updated
- Document any customizations
- Share knowledge with team members

## 🎯 Quick Start Checklist

- [ ] Server setup completed
- [ ] SSH key authentication configured
- [ ] Deployment script created and customized with your server IP
- [ ] PM2 configuration updated for static site serving
- [ ] Health check endpoint configured
- [ ] First deployment tested successfully
- [ ] Monitoring and logging verified
- [ ] Rollback procedure tested

## 📞 Support

If you encounter issues:
1. Check the troubleshooting section above
2. Verify all configuration values are correct
3. Check server logs: `pm2 logs frontend-staging`
4. Test individual components (SSH, build, upload) separately

---

**Happy Deploying! 🚀**
