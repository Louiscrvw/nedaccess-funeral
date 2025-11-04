# 🚀 Server Setup for Frontend Deployment

This guide shows how to set up nginx on your staging server to serve the frontend static files.

## 📋 Server Setup Commands

Run these commands on your staging server:

### 1. Install Nginx
```bash
sudo apt update
sudo apt install nginx -y
```

### 2. Create Directory Structure
```bash
sudo mkdir -p /var/www/frontend-staging/{current,releases,uploads}
sudo chown -R deployer:deployer /var/www/frontend-staging
sudo chmod -R 755 /var/www/frontend-staging
```

### 3. Configure Nginx
```bash
# Copy the nginx configuration
sudo cp nginx-frontend.conf /etc/nginx/sites-available/frontend-staging

# Enable the site
sudo ln -s /etc/nginx/sites-available/frontend-staging /etc/nginx/sites-enabled/

# Remove default nginx site (optional)
sudo rm -f /etc/nginx/sites-enabled/default

# Test nginx configuration
sudo nginx -t

# Start and enable nginx
sudo systemctl start nginx
sudo systemctl enable nginx
```

### 4. Configure Firewall (if needed)
```bash
sudo ufw allow 'Nginx Full'
sudo ufw allow ssh
sudo ufw enable
```

## 🔧 Nginx Configuration Features

The `nginx-frontend.conf` includes:

- **SPA Support**: Handles client-side routing with `try_files`
- **Gzip Compression**: Reduces file sizes
- **Static Asset Caching**: 1-year cache for JS/CSS/images
- **Security Headers**: XSS protection, content type sniffing prevention
- **Logging**: Access and error logs

## 🚀 Deployment Process

1. **Local Build**: `yarn build` creates the `dist` folder
2. **Package**: Only the `dist` folder is packaged (much smaller)
3. **Upload**: Transferred to server
4. **Extract**: Creates new release directory
5. **Symlink**: Updates nginx document root
6. **Reload**: Nginx picks up changes instantly

## 📊 Benefits of This Approach

✅ **Much Simpler**: No Node.js dependencies on server  
✅ **Faster**: Nginx serves static files directly  
✅ **Smaller Packages**: Only uploads built files, not source  
✅ **No PM2 Needed**: Nginx handles everything  
✅ **Better Performance**: Nginx is optimized for static files  
✅ **Automatic Restart**: File changes trigger nginx reload  

## 🔍 Monitoring

```bash
# Check nginx status
sudo systemctl status nginx

# View nginx logs
sudo tail -f /var/log/nginx/frontend-staging.access.log
sudo tail -f /var/log/nginx/frontend-staging.error.log

# Test configuration
sudo nginx -t
```

## 🎯 Usage

After server setup, deploy with:
```powershell
powershell -ExecutionPolicy Bypass -File .\deploy-staging-simple.ps1
```

The frontend will be available at your server's IP address on port 80.
