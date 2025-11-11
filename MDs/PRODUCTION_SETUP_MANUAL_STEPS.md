# Production Setup - Manual Steps Required

## Current Status

SSH key has been generated locally at: `C:\Users\Barend.devilliers\.ssh\id_ed25519_prod`

## Manual Steps Required

### Step 1: Copy SSH Key to Production Server

You need to manually copy the SSH public key to the production server. Run this command and enter the password when prompted:

```powershell
# Run from PowerShell
cd C:\devs\NedAccess\NedAccess
.\setup-prod-ssh.ps1
```

**OR manually:**

```powershell
# Get the public key
Get-Content "$HOME\.ssh\id_ed25519_prod.pub"

# Copy it to the server (enter password when prompted)
Get-Content "$HOME\.ssh\id_ed25519_prod.pub" | ssh nedaccessprodww1@102.218.213.62 "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"

# Test the connection
ssh -i "$HOME\.ssh\id_ed25519_prod" nedaccessprodww1@102.218.213.62 "echo 'SSH key setup successful!'"
```

### Step 2: Once SSH Key is Setup, Continue with Server Setup

After SSH key is configured, run these commands on the production server:

```bash
# SSH into production
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62

# Then run the automated setup script that will be created
sudo bash /tmp/prod-server-setup.sh
```

## Automated Setup Scripts Created

The following scripts have been created and are ready:

1. `setup-prod-ssh.ps1` - SSH key setup (needs manual password input)
2. `create-production-release.ps1` - Tag releases for production deployment (ready to use)
3. `prod-server-setup.sh` - Will be created to automate server configuration

## Next Steps After SSH Key Setup

Once you've completed the SSH key setup manually:

1. The automated deployment scripts will handle the rest
2. Database setup (manual)
3. Initial production deployment
4. SSL certificate generation

## Production Server Details

- **Server IP:** 102.218.213.62
- **Username:** nedaccessprodww1
- **Domain:** nedaccess.today.com.na
- **Database:** w3.today-ww.net
- **DB Names:** nedaccess, nedaccess_logs
- **DB User:** nedaccess_user

## Files Created So Far

- ✅ `setup-prod-ssh.ps1` - SSH key setup script
- ✅ `C:\Users\Barend.devilliers\.ssh\id_ed25519_prod` - SSH private key
- ✅ `C:\Users\Barend.devilliers\.ssh\id_ed25519_prod.pub` - SSH public key

## Remaining Automated Tasks

Once SSH access is confirmed, the following will be automated:

- Server directory structure creation
- nginx installation and configuration
- SSL certificate generation
- Git repository cloning
- Deployment script creation
- Database migrations
- Initial deployment

