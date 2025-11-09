# Production Deployment - Quick Start Guide

**Last Updated:** 2025-11-07  
**Status:** Infrastructure Complete - Ready for Deployment

---

## 🎯 What's Been Done

**All production deployment infrastructure has been created and is ready to use:**

✅ 4 Automation Scripts  
✅ 2 Configuration Templates  
✅ 5 Documentation Files  
✅ Complete DevOps Workflow  
✅ Security Best Practices  

---

## 📦 What You Have

### Scripts (Ready to Use)

| Script | Purpose | Status |
|--------|---------|--------|
| `setup-prod-ssh.ps1` | SSH key setup | ✅ Run this first |
| `create-production-release.ps1` | Create release tags | ✅ Ready |
| `prod-server-setup.sh` | Server infrastructure | ✅ Upload & run |
| `deploy-production.sh` | Deploy releases | ✅ Upload & run |

### Templates (Fill in Values)

| Template | Purpose | Action |
|----------|---------|--------|
| `backend-prod.env.template` | Backend config | Fill credentials |
| `frontend-prod.env.template` | Frontend config | Usually no changes |

### Documentation (Read Me!)

| Document | What's Inside |
|----------|---------------|
| `PRODUCTION_DEPLOYMENT_GUIDE.md` | **START HERE** - Complete guide |
| `PRODUCTION_SETUP_STATUS.md` | Status & checklist |
| `PROD_QUICK_REFERENCE.md` | Command cheat sheet |
| `PRODUCTION_SETUP_MANUAL_STEPS.md` | Manual steps list |
| `SESSION_SUMMARY_PRODUCTION_SETUP.md` | What was built |

---

## 🚀 Quick Start (3 Steps)

### Step 1: Setup SSH Access

```powershell
cd C:\devs\NedAccess\NedAccess
.\setup-prod-ssh.ps1
# Enter password when prompted
```

### Step 2: Setup Server

```powershell
# Upload server setup script
scp -i $HOME\.ssh\id_ed25519_prod prod-server-setup.sh nedaccessprodww1@102.218.213.62:/tmp/

# SSH in and run it
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62
sudo bash /tmp/prod-server-setup.sh
```

### Step 3: Deploy

```powershell
# Create release
.\create-production-release.ps1 -Version "v1.0.0"

# Deploy
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62
/var/www/nedaccess.today.com.na/deploy-production.sh v1.0.0
```

---

## 📋 Complete Checklist

Before deploying, complete these steps:

### Pre-Deployment

- [ ] Run `setup-prod-ssh.ps1` (needs password input)
- [ ] Test SSH connection works without password
- [ ] Prepare database password
- [ ] Generate JWT and session secrets
- [ ] Prepare AWS credentials (if needed)

### Server Setup

- [ ] Upload `prod-server-setup.sh` to `/tmp/`
- [ ] Run with sudo on production server
- [ ] Provide Git repository URL when prompted
- [ ] Upload `deploy-production.sh` to server
- [ ] Make `deploy-production.sh` executable

### Configuration

- [ ] Create production databases (nedaccess, nedaccess_logs)
- [ ] Create backend `.env` on server (use template)
- [ ] Create frontend `.env` on server (use template)
- [ ] Configure DNS (point to 102.218.213.62)
- [ ] Wait for DNS propagation
- [ ] Generate SSL certificates with certbot

### First Deployment

- [ ] Create release tag v1.0.0
- [ ] Run deployment script
- [ ] Check PM2 status
- [ ] Test health endpoint
- [ ] Test in browser
- [ ] Configure PM2 log rotation

---

## 🎓 Learn the Workflow

### Development → Production Flow

```
1. Develop & Test Locally
   ↓
2. Deploy to Staging
   ↓
3. Test on Staging
   ↓
4. Create Release Tag
   └─> .\create-production-release.ps1 -Version "v1.x.x"
   ↓
5. Deploy to Production
   └─> ./deploy-production.sh v1.x.x
   ↓
6. Verify Production
   └─> Health checks, PM2 status, browser test
```

**Time per deployment:** ~5 minutes (after initial setup)

---

## 🔧 Common Commands

### Create Release

```powershell
cd C:\devs\NedAccess\NedAccess
.\create-production-release.ps1 -Version "v1.1.0"
```

### Deploy

```bash
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62
/var/www/nedaccess.today.com.na/deploy-production.sh v1.1.0
```

### Check Status

```bash
pm2 status
curl https://nedaccess.today.com.na/api/healthz
pm2 logs backend-production
```

### Rollback

```bash
/var/www/nedaccess.today.com.na/deploy-production.sh v1.0.0
```

---

## 📖 Documentation Guide

| Want to... | Read this... |
|------------|--------------|
| **Get started** | `PRODUCTION_DEPLOYMENT_GUIDE.md` |
| **See what's done** | `PRODUCTION_SETUP_STATUS.md` |
| **Find commands** | `PROD_QUICK_REFERENCE.md` |
| **Understand the build** | `SESSION_SUMMARY_PRODUCTION_SETUP.md` |
| **Quick steps** | This file (README) |

---

## 🏗️ What's Automated

Once setup is complete, these are automatic:

✅ Git checkout of specific tag  
✅ Backend build (TypeScript compilation)  
✅ Frontend build (Vite bundling)  
✅ Dependency installation  
✅ Database migrations  
✅ Service restarts (PM2)  
✅ Health verification  
✅ Log rotation  

---

## ⚠️ What's Manual

These require your action:

🔐 SSH key copying (one-time, needs password)  
🗄️ Database creation (one-time, needs DBA)  
⚙️ .env file creation (one-time, secure values)  
🌐 DNS configuration (one-time, needs DNS panel)  
🔒 SSL certificate (one-time, then auto-renews)  
🏷️ Release tagging (requires judgment)  
✅ Deployment approval (requires testing)  

---

## 🔒 Security Features

Built-in security:

- ✅ SSH key authentication (no passwords)
- ✅ HTTPS enforced (SSL/TLS)
- ✅ Secure .env files (chmod 600)
- ✅ Rate limiting
- ✅ Security headers
- ✅ Separate logs database
- ✅ Audit trail (git tags)

---

## 📊 Server Information

**Production Server:**
- IP: `102.218.213.62`
- User: `nedaccessprodww1`
- Domain: `nedaccess.today.com.na`

**Database:**
- Server: `w3.today-ww.net`
- Databases: `nedaccess`, `nedaccess_logs`
- User: `nedaccess_user`

**Paths on Server:**
- Base: `/var/www/nedaccess.today.com.na/`
- Backend: `/var/www/nedaccess.today.com.na/backend/`
- Frontend: `/var/www/nedaccess.today.com.na/frontend/`
- Deploy Script: `/var/www/nedaccess.today.com.na/deploy-production.sh`

---

## 🆘 Get Help

**Something not working?**

1. Check `PRODUCTION_DEPLOYMENT_GUIDE.md` - Has troubleshooting section
2. Use `PROD_QUICK_REFERENCE.md` - Command reference
3. Review `PRODUCTION_SETUP_STATUS.md` - Checklist

**Common Issues:**

| Issue | Solution |
|-------|----------|
| Can't SSH | Run `setup-prod-ssh.ps1` again |
| Backend won't start | Check `.env` file exists and DB credentials |
| Frontend 404 | Check nginx config and dist directory |
| SSL error | Run certbot after DNS is configured |
| Health check fails | Check PM2 logs with `pm2 logs` |

---

## ⏱️ Time Investment

**Initial Setup:** ~2 hours (one-time)  
**Future Deployments:** ~5 minutes each  

Worth it! 🎉

---

## ✨ Key Benefits

**What you get with this system:**

1. **Safe Deployments**
   - Production always deploys tested code from staging
   - Tag-based releases ensure traceability
   - Easy rollback to any previous version

2. **Fast Deployments**
   - Single command to deploy
   - Automated build and migration
   - Zero-downtime updates

3. **Professional Workflow**
   - Clear separation: development → staging → production
   - Audit trail with git tags
   - Monitoring and logging built-in

4. **Peace of Mind**
   - Health checks verify deployments
   - PM2 keeps services running
   - SSL auto-renews

---

## 🎉 You're Ready!

Everything is prepared. Just follow the checklist above, and you'll have a production-ready NedAccess deployment with professional DevOps practices.

**Start with:** `PRODUCTION_DEPLOYMENT_GUIDE.md`

---

## 📞 Quick Reference

```powershell
# SSH into production
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62

# Create release
.\create-production-release.ps1 -Version "v1.0.0"

# Deploy
./deploy-production.sh v1.0.0

# Check health
curl https://nedaccess.today.com.na/api/healthz

# View status
pm2 status

# View logs
pm2 logs
```

---

**Happy Deploying!** 🚀

*For complete instructions, see: `PRODUCTION_DEPLOYMENT_GUIDE.md`*


