# AWS Rekognition Services

## API Calls Used

### 1. DetectFaces
- **Purpose**: Analyze face quality in selfies and ID documents
- **Returns**: Brightness, sharpness, pose, eyes open, age range, gender, confidence
- **Usage**: 2x per KYC (selfie + ID document quality validation)
- **Limit**: 15MB max file size

### 2. CompareFaces
- **Purpose**: Match faces between images (KYC verification)
- **Returns**: Similarity score (0-100%)
- **Usage**: 3x per KYC
  - Selfie vs ID photo (90% threshold)
  - Liveness reference vs selfie (90% threshold)
  - Liveness reference vs ID photo (85% threshold)
- **Limit**: 15MB max per image

### 3. CreateFaceLivenessSession
- **Purpose**: Create anti-spoofing liveness verification session
- **Returns**: Session ID for frontend
- **Settings**: AuditImagesLimit: 2
- **Security**: Uses temporary STS credentials (AssumeRole)

### 4. GetFaceLivenessSessionResults
- **Purpose**: Retrieve liveness check results
- **Returns**: Status (SUCCEEDED/FAILED), confidence score, reference image, audit images
- **Threshold**: 90% confidence minimum

## Total Per KYC Verification
**7 Rekognition API calls** (2 DetectFaces + 3 CompareFaces + 1 Create + 1 GetResults)

## Environment Variables
```bash
FACE_MATCH_THRESHOLD=90               # Selfie vs ID
FACE_MATCH_ID_THRESHOLD=85            # Liveness vs ID
LIVENESS_CONFIDENCE_THRESHOLD=90      # Min liveness confidence
LIVENESS_STS_ROLE_ARN=arn:aws:...     # IAM role for sessions
LIVENESS_SESSION_DURATION_SECONDS=900 # 15 minutes
```

## Code Locations
- Face operations: `backend/src/services/rekognition.ts`
- Liveness operations: `backend/src/services/faceLiveness.ts`
