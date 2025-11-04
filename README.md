# NedAccess

**Customer onboarding, KYC verification, and application processing platform**

NedAccess is a comprehensive digital platform for managing customer onboarding, Know Your Customer (KYC) verification, dynamic form-based applications, document management, and workflow automation. Built with modern technologies and designed for scalability, security, and compliance.

## 🏗️ Monorepo Structure

This is a Yarn workspaces monorepo containing:

```
nedaccess/
├── backend/          # Node.js/Express API server (@nedaccess/backend)
├── frontend/         # React/Vite web application (@nedaccess/frontend)
├── docs/             # Centralized documentation
└── (this README)
```

### Workspaces

- **Backend** - RESTful API, database layer, AWS integrations, background jobs
- **Frontend** - React SPA with MUI, form rendering, KYC flows, admin portal

## 🚀 Quick Start

### Prerequisites

- **Node.js**: 20 or higher
- **Yarn**: 4+ (managed via Corepack)
- **Database**: Microsoft SQL Server (two databases: ops + logs)

### Initial Setup

1. **Enable Corepack** (if not already enabled):
   ```powershell
   corepack enable
   ```

2. **Install all dependencies**:
   ```powershell
   yarn install
   ```

3. **Configure environments**:
   - Create `backend/.env` (see [backend setup](./docs/backend/README.md#environment))
   - Create `frontend/.env.local` if needed (see [frontend setup](./docs/frontend/README.md#environment))

4. **Run database migrations**:
   ```powershell
   cd backend
   yarn migrate:ops
   yarn migrate:logs
   ```

5. **Start development servers**:

   **Backend** (in one terminal):
   ```powershell
   yarn dev:backend
   # Starts on http://localhost:3000
   ```

   **Frontend** (in another terminal):
   ```powershell
   yarn dev:frontend
   # Starts on http://localhost:5173
   ```

## 📦 Common Commands

### From Repository Root

```powershell
# Install all workspace dependencies
yarn install

# Build all workspaces
yarn build:all

# Build individual workspace
yarn build:backend
yarn build:frontend

# Start development servers
yarn dev:backend
yarn dev:frontend

# Start production builds
yarn start:backend
yarn start:frontend
```

### From Workspace Directory

```powershell
# Backend-specific
cd backend
yarn dev              # Development server with hot reload
yarn build            # Build for production
yarn test             # Run tests
yarn migrate:ops      # Run database migrations

# Frontend-specific
cd frontend
yarn dev              # Development server
yarn build            # Build for production
yarn lint             # Run ESLint
yarn preview          # Preview production build
```

## 🏛️ Architecture

### Backend
- **Framework**: Express 5, TypeScript
- **Database**: TypeORM with MSSQL (dual data sources)
- **Auth**: JWT with httpOnly cookies + Bearer token support
- **Cloud**: AWS (Textract, Rekognition, S3)
- **Jobs**: Bull queues with Redis
- **API Docs**: Swagger UI at `/docs` (dev mode)

**Key Features:**
- User-scoped KYC verification (Rekognition face matching)
- Dynamic form rendering with conditional logic
- Document upload, analysis (Textract), and storage
- Role-based access (user, agent, ops, admin)
- Application workflow management
- SFTP exports and integrations

### Frontend
- **Framework**: React 19, TypeScript, Vite 7
- **UI**: Material-UI (MUI) 7, Emotion
- **State**: Zustand (auth), TanStack Query (server state)
- **Routing**: React Router 7
- **Forms**: React Hook Form + Zod validation

**Key Features:**
- Mobile-first responsive design
- Dynamic form rendering from JSON schemas
- Multi-step KYC flow with liveness detection
- Document upload with progress tracking
- Agent and admin portals
- Application management and submission

## 📚 Documentation

All documentation lives in the `docs/` directory:

- **[Backend Documentation](./docs/backend/README.md)** - API, database, scripts, deployment
- **[Frontend Documentation](./docs/frontend/README.md)** - Components, hooks, theming, integration
- **[Frontend Guides](./docs/README.md#frontend-guides)** - Form definitions, document upload, dropdowns
- **[Deployment Guide](./docs/deployment/README.md)** - Staging and production deployment
- **[Implementation Summaries](./docs/README.md#implementation)** - Technical decisions and fixes

See [docs/README.md](./docs/README.md) for the complete documentation index.

## 🔒 Security

- JWT-based authentication with secure httpOnly cookies
- Role-based access control (RBAC)
- CORS with origin allowlist
- Rate limiting on all endpoints
- Helmet security headers
- CSRF protection
- SQL injection prevention via parameterized queries
- File upload validation and size limits

## 🧪 Testing

```powershell
# Backend tests
cd backend
yarn test

# Frontend linting
cd frontend
yarn lint
```

## 🚢 Deployment

Deployment can be done per workspace or together. See the [Deployment Guide](./docs/deployment/README.md) for details.

**Quick Deploy to Staging:**

```powershell
# Backend
cd backend
.\deploy-staging.ps1

# Frontend
cd frontend
.\deploy-staging.ps1
```

Both workspaces have independent deployment scripts that handle:
- Building production assets
- Creating deployment archives
- Uploading to servers
- Running migrations (backend)
- Restarting services (PM2 for backend)
- Health checks

## 🛠️ Development Workflow

1. **Create a feature branch**:
   ```powershell
   git checkout -b feature/your-feature-name
   ```

2. **Make changes** in the appropriate workspace(s)

3. **Test locally**:
   - Backend: `cd backend && yarn test`
   - Frontend: `cd frontend && yarn build` (check for TypeScript errors)

4. **Commit changes**:
   ```powershell
   git add .
   git commit -m "feat: your feature description"
   ```

5. **Push and create PR**:
   ```powershell
   git push origin feature/your-feature-name
   ```

## 📋 Environment Variables

### Backend (Required)
```bash
PORT=3000
NODE_ENV=development
OPS_DB_HOST=localhost
OPS_DB_NAME=verifytoday
LOGS_DB_HOST=localhost
LOGS_DB_NAME=verifytoday_logs
JWT_SECRET=your_secret_key
FRONTEND_ORIGIN=http://localhost:5173
```

### Frontend (Optional)
```bash
VITE_API_BASE_URL=http://localhost:3000
```

For complete environment configuration, see workspace-specific documentation.

## 🤝 Contributing

1. Follow the established code style in each workspace
2. Write meaningful commit messages
3. Update documentation when adding features
4. Test changes locally before pushing
5. Keep workspace dependencies isolated

### Code Standards

- **Backend**: TypeScript strict mode, async/await patterns
- **Frontend**: Functional components, hooks, TypeScript strict
- **Both**: Descriptive variable names, comments for complex logic

## 📞 Support

For questions or issues:
1. Check the relevant documentation in `docs/`
2. Review existing issues in the repository
3. Contact the development team

## 📄 License

Private and proprietary. Internal use only.

---

**Repository:** https://github.com/YOUR_ORG/nedaccess  
**Last Updated:** November 2025
