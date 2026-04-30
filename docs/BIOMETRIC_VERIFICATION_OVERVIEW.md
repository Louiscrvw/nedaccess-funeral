# NedAccess Biometric Verification — Generic Overview

This document describes how the NedAccess KYC pipeline performs **biometric verification** of a user's identity. It covers the two AWS Rekognition capabilities that underpin the flow:

1. **Face Liveness** — proves a real human is present in front of the camera (anti-spoofing).
2. **Face Comparison** — proves that the human captured during liveness (and in the captured selfies) is the same person whose photo appears on the ID document.

The document also explains how AWS access is configured (keys, IAM role, STS scoping) and exactly which fields from each AWS response are consumed by the application logic.

---

## 1. High-Level Architecture

```
                ┌───────────────────────────────────────────────────────┐
                │                       Frontend (React)                │
                │                                                       │
                │   AmplifyLivenessCheck  ──►  FaceLivenessDetectorCore │
                │           │                           ▲               │
                │           │  scoped STS creds         │ video stream  │
                └───────────┼───────────────────────────┼───────────────┘
                            │                           │
                            ▼                           ▼
                ┌───────────────────────┐   ┌──────────────────────────┐
                │   Backend API (Node)  │   │   AWS Rekognition (Cloud)│
                │                       │   │                          │
                │  /kyc/liveness/start  │──►│ CreateFaceLivenessSession│
                │  /kyc/liveness/result │──►│ GetFaceLivenessSession   │
                │  /kyc/identity/parse  │──►│ DetectFaces, CompareFaces│
                │                       │   │                          │
                │  STS AssumeRole       │──►│ AWS STS                  │
                └──────────┬────────────┘   └──────────────────────────┘
                           │
                           ▼
                ┌──────────────────────────────────────────┐
                │ MS SQL Server                            │
                │   kyc_sessions, kyc_documents,           │
                │   liveness_verifications, identities,    │
                │   selfie_comparisons, aws_credentials,   │
                │   aws_config                             │
                └──────────────────────────────────────────┘
```

The biometric flow is split into two cooperating layers:

- **Backend** owns the long-lived AWS credentials, creates the liveness session, retrieves results, runs the face comparisons against stored documents, and persists everything to MS SQL.
- **Frontend** never sees the long-lived AWS keys. It only receives **temporary, narrowly-scoped STS credentials** that allow it to start one specific liveness session.

Key source files:

| Concern | File |
|---|---|
| AWS client bootstrap (Rekognition / STS / S3 / Textract) | `backend/src/config/aws.ts` |
| Liveness orchestration (Create/Get/Compare/Save) | `backend/src/services/faceLiveness.ts` |
| Face quality + face comparison (DetectFaces, CompareFaces) | `backend/src/services/rekognition.ts` |
| STS scoping for the frontend | `backend/src/services/livenessCreds.ts` |
| Runtime config (thresholds, role ARN, external id) | `backend/src/services/awsConfig.ts` |
| Liveness HTTP endpoints | `backend/src/routes/kyc.liveness.ts` |
| Identity processing (OCR + comparisons + cross-checks) | `backend/src/services/kyc.ts` |
| Frontend liveness widget | `frontend/src/components/kyc/AmplifyLivenessCheck.tsx` |
| Frontend liveness API client | `frontend/src/lib/livenessApi.ts` |

---

## 2. AWS Setup (Keys, IAM Role, STS)

The system supports two credential sources, in this order of preference:

1. **Database** — the `aws_credentials` table (preferred; rotatable without redeploy).
2. **Environment variables** — `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` (fallback).

In **both** modes, the long-lived credentials are kept on the backend. The frontend always receives short-lived **STS** credentials produced by `sts:AssumeRole` against a dedicated **liveness role**.

### 2.1 Required AWS Resources

You need to create:

| Resource | Purpose |
|---|---|
| `NedAccess-Rekognition-Liveness-Policy` | Allows `rekognition:CreateFaceLivenessSession`, `StartFaceLivenessSession`, `GetFaceLivenessSessionResults`. |
| `NedAccess-Backend-Liveness-Role` | The role that the backend assumes to issue scoped credentials for the frontend. Has the policy above attached. |
| Backend IAM principal (user or instance role) | Needs `sts:AssumeRole` on the role above, plus permission to call `rekognition:DetectFaces` and `rekognition:CompareFaces` directly (these are not done via AssumeRole — they run with the backend's base credentials). |

### 2.2 IAM Policy — Liveness Role

Attach to `NedAccess-Backend-Liveness-Role`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "rekognition:CreateFaceLivenessSession",
        "rekognition:StartFaceLivenessSession",
        "rekognition:GetFaceLivenessSessionResults"
      ],
      "Resource": "*"
    }
  ]
}
```

### 2.3 IAM Policy — Backend Principal (base credentials)

In addition to assuming the liveness role, the backend's own credentials must be able to call the synchronous Rekognition operations used during identity processing:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "sts:AssumeRole"
      ],
      "Resource": "arn:aws:iam::ACCOUNT_ID:role/NedAccess-Backend-Liveness-Role"
    },
    {
      "Effect": "Allow",
      "Action": [
        "rekognition:DetectFaces",
        "rekognition:CompareFaces",
        "rekognition:GetFaceLivenessSessionResults"
      ],
      "Resource": "*"
    }
  ]
}
```

### 2.4 Trust Policy on the Liveness Role

The trust policy must allow your backend principal to assume it. Use **whichever** principal applies to your deployment:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "AWS": "arn:aws:iam::ACCOUNT_ID:user/nedaccess-backend-user"
      },
      "Action": "sts:AssumeRole",
      "Condition": {
        "StringEquals": { "sts:ExternalId": "your-external-id-value" }
      }
    }
  ]
}
```

The `sts:ExternalId` condition is **strongly recommended** as a defence against the AWS "confused deputy" problem. The matching value must be stored in `aws_config` under the key `LIVENESS_EXTERNAL_ID` (see §2.6).

### 2.5 Storing the Long-Lived Backend Credentials

#### Option A — Database (preferred)

Insert into `aws_credentials`:

```sql
INSERT INTO aws_credentials (access_key_id, secret_access_key, region, is_active, rotated_at)
VALUES (
  'AKIA...........',
  '<encrypted-with-openSecret>',
  'us-east-1',
  1,
  GETUTCDATE()
);
```

The `secret_access_key` is encrypted at rest using the `openSecret`/`sealSecret` helpers in `backend/src/services/secrets.ts`. `loadAwsCredentials()` (in `backend/src/config/aws.ts`) selects `TOP 1 ... WHERE is_active=1 ORDER BY rotated_at DESC`, decrypts the secret, and caches it for 5 minutes. To rotate, insert a new row with `is_active=1` and (optionally) deactivate the previous one — or call `refreshAwsClients()` to flush the cache immediately.

#### Option B — Environment variables (fallback)

In `backend/.env`:

```
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=AKIA............
AWS_SECRET_ACCESS_KEY=...........
```

If the database table has no active row, the backend logs a warning and falls back to these.

### 2.6 Configuring Liveness Behaviour

Two layers of configuration apply, in order:

1. `aws_config` table — for values that may need to change at runtime without a redeploy.
2. `.env` — for default fallbacks.

The runtime values consumed by the liveness flow:

| Key | Type | Default | Purpose |
|---|---|---|---|
| `LIVENESS_MODE` | `heuristic` \| `rekognition` | `heuristic` | Switches between heuristic (no AWS) and real Rekognition liveness. Production must be `rekognition`. |
| `LIVENESS_STS_ROLE_ARN` | string | — | ARN of `NedAccess-Backend-Liveness-Role`. **Required** in production. |
| `LIVENESS_EXTERNAL_ID` | string | — | Value passed as `ExternalId` to `AssumeRole`. Must match the trust policy condition. |
| `LIVENESS_CREDS_TTL_MIN` | int (5–60) | `15` | TTL in minutes for the STS-issued credentials. |
| `LIVENESS_SESSION_DURATION_SECONDS` | int (900–3600) | `900` | `DurationSeconds` passed to `AssumeRole` (15 min minimum because Rekognition requires it). |
| `LIVENESS_CONFIDENCE_THRESHOLD` | number 0–100 | `80` | Minimum AWS-reported liveness confidence to mark `PASSED`. |
| `LIVENESS_PASS_THRESHOLD` | int 0–100 | `80` | Used by client display logic. |
| `FACE_MATCH_THRESHOLD` | int 0–100 | `85` | Selfie ↔ ID Front / ID Hold similarity threshold. |
| `FACE_MATCH_ID_THRESHOLD` | int 0–100 | `85` | Liveness reference image ↔ ID Front threshold (typically slightly lower because ID photos are older / lower quality). |
| `REQUIRE_LIVENESS` | boolean | `false` | If true, KYC sessions cannot pass without a successful liveness check. |
| `BYPASS_LIVELINESS` | boolean | `false` | Dev-only short-circuit. Skips AWS entirely and inserts a `PASSED` record. |

The functions `getAwsConfig(key, defaultValue)` and `getLivenessExternalId()` in `backend/src/services/awsConfig.ts` are the canonical readers — they cache values for 5 minutes and transparently fall back to `env`.

### 2.7 Frontend Configuration

The frontend itself **does not** need any AWS keys. It receives them per-session from the backend. The Amplify SDK is initialised inline in `AmplifyLivenessCheck.tsx`:

```ts
const credentialProvider = async () => ({
  accessKeyId: sessionData.credentials.accessKeyId,
  secretAccessKey: sessionData.credentials.secretAccessKey,
  sessionToken: sessionData.credentials.sessionToken,
  expiration: new Date(sessionData.credentials.expiration),
});

<FaceLivenessDetectorCore
  sessionId={sessionData.sessionId}
  region={sessionData.region}
  config={{ credentialProvider }}
  onAnalysisComplete={handleAnalysisComplete}
  onError={handleDetectorError}
/>
```

The credentials returned to the frontend are scoped by an inline session policy that allows **only** `rekognition:StartFaceLivenessSession` (see `getSessionCredentials()` in `backend/src/services/faceLiveness.ts`). Even if these creds were exfiltrated via XSS, they cannot be used to call `CompareFaces`, `SearchFaces`, or any other AWS API.

---

## 3. The Biometric Pipeline

A KYC session that requires biometrics goes through the following ordered stages:

1. **Document capture** — user uploads ID front, ID back, selfie, and ID-hold (selfie holding the ID).
2. **Face quality pre-check** — `DetectFaces` validates each captured image is usable.
3. **Face comparison (precompute)** — selfie ↔ ID front and selfie ↔ ID hold are computed in the background with `CompareFaces`.
4. **Liveness session** — frontend records a short video; AWS produces a `Confidence` score and a `ReferenceImage` of the actual person seen by the camera.
5. **Liveness reference comparison** — the AWS reference image is compared back against the stored ID photos with `CompareFaces`.
6. **Decision** — pass/fail is computed from face match thresholds, liveness confidence, and an inter-comparison consistency check.
7. **Persistence** — `liveness_verifications`, `selfie_comparisons`, `kyc_sessions`, and `identities` rows are written.

### 3.1 Stage 1 — Document Capture

Documents are stored in `kyc_documents` either as filesystem paths (legacy) or as SQL Server `varbinary` blobs (`file_content`). The four document keys used downstream are:

- `kyc_id_front`
- `kyc_id_back`
- `kyc_selfie`
- `kyc_id_hold`

These IDs are pinned to the `kyc_sessions` row (`id_front_doc_id`, `id_back_doc_id`, `selfie_doc_id`, `id_hold_doc_id`) so subsequent steps know which images to operate on.

### 3.2 Stage 2 — Face Quality (`DetectFaces`)

`backend/src/services/rekognition.ts → detectFaceQuality()` calls Rekognition with `Attributes: ['ALL']`. The fields consumed from the response:

| AWS field | Used as | What we do with it |
|---|---|---|
| `FaceDetails[0]` exists? | `hasFace` | If false, the document is rejected before any further processing. |
| `FaceDetails[0].Quality.Brightness` | `quality.brightness` | Surfaced to UI / logged for diagnostics. |
| `FaceDetails[0].Quality.Sharpness` | `quality.sharpness` | Surfaced to UI / logged for diagnostics. |
| `FaceDetails[0].Pose` (Pitch/Roll/Yaw) | `quality.pose` | Used by document-validation rules to reject images where the head is turned too far. |
| `FaceDetails[0].EyesOpen.Value` | `quality.eyesOpen` | Required to be `true` for selfies. |
| `FaceDetails[0].MouthOpen.Value` | `quality.mouthOpen` | Logged; fed into anti-spoof heuristics. |
| `FaceDetails[0].Confidence` | `quality.confidence` | Minimum threshold enforced before accepting the image as a face. |
| `FaceDetails[0].AgeRange` | `quality.ageRange` | Cross-checked against the DOB extracted from the ID by Textract (see `runKyc()` consistency block). |
| `FaceDetails[0].Gender` | `quality.gender` | Cross-checked against the gender extracted from the ID. |

Important guard in `rekognition.ts`:

```ts
export const MAX_SYNC_BYTES = 15 * 1024 * 1024; // 15MB
export function guardSyncSize(bytes: Uint8Array) { /* throws file_too_large */ }
```

After every comparison, the buffers are explicitly zeroed (`bytes.fill(0)`) to avoid lingering biometric data in process memory.

### 3.3 Stage 3 — Face Comparison Precompute (`CompareFaces`)

`POST /kyc/sessions/:kycSessionId/precompute-face-match` (in `kyc.liveness.ts`) is fired **immediately after** liveness passes, while the user is still typing identity fields. It runs in `setImmediate(...)` and responds `202` instantly so the UI never blocks.

Logic:

1. Load the three docs (`selfie`, `id_front`, `id_hold`) by ID.
2. Look up cached results in `selfie_comparisons` keyed by `(kyc_session_id, compared_to, selfie_doc_id, target_doc_id)`. If present and the doc IDs still match, skip Rekognition.
3. Otherwise call `compareFaceBytes(selfieBytes, targetBytes, FACE_MATCH_THRESHOLD)` for each of:
   - `compared_to = 'id_front'`
   - `compared_to = 'id_hold'`
4. Persist each result to `selfie_comparisons` with `similarity`, `threshold`, `passed`, `selfie_doc_id`, `target_doc_id`.

Fields consumed from the `CompareFacesCommand` response:

| AWS field | Used as | What we do with it |
|---|---|---|
| `FaceMatches[0].Similarity` | `similarity` (0–100) | Stored. Compared against `FACE_MATCH_THRESHOLD` to set `passed`. |
| `FaceMatches[0].Face.Confidence` | (not stored) | Implicitly trusted — `CompareFaces` only returns matches above the request `SimilarityThreshold`. |
| `UnmatchedFaces` | (informational) | If non-empty in the source we treat it as failure (no `FaceMatches[0]`). |
| `SourceImageFace.Confidence` | (informational) | Not currently stored; logged in debug mode. |

If `FaceMatches` is empty (no face above the threshold), `similarity` is recorded as `0` and `passed=false`.

### 3.4 Stage 4 — Liveness Session (`CreateFaceLivenessSession` + Amplify SDK)

This is a multi-actor flow that produces an anti-spoof verdict and a trustworthy reference image.

**Backend — `POST /kyc/liveness/start`:**

1. `getCreationCredentials()` → `STS:AssumeRole` against `LIVENESS_STS_ROLE_ARN` to get short-lived creds with the role's full Rekognition liveness permissions.
2. Construct a temporary `RekognitionClient` with those creds.
3. Call `CreateFaceLivenessSession({ Settings: { AuditImagesLimit: 2 } })` → AWS returns a `SessionId`.
4. `getSessionCredentials(sessionId)` → `STS:AssumeRole` again, **but** with an inline session policy locking the creds to `rekognition:StartFaceLivenessSession` only.
5. Persist a row in `kyc_sessions` (status `CREATED`) and `liveness_verifications` (status `IN_PROGRESS`).
6. Return `{ sessionId, region, credentials, kycSessionId }` to the browser.

**Frontend — `<FaceLivenessDetectorCore>`:**

The Amplify component opens the camera, displays the oval guide / hint texts, performs the brief flashing-light challenge, streams video to AWS over a WebSocket negotiated with the scoped credentials, and then calls back with `onAnalysisComplete`. No video bytes ever pass through our backend.

**Backend — `GET /kyc/liveness/:kycSessionId/result`:**

Calls `GetFaceLivenessSessionResultsCommand({ SessionId })` and reads:

| AWS field | Used as | What we do with it |
|---|---|---|
| `Status` | `livenessResult.status` | Must equal `SUCCEEDED` for the session to be eligible to pass. Other values: `FAILED`, `IN_PROGRESS`, `EXPIRED`. |
| `Confidence` | `livenessResult.confidence` (0–100) | Compared against `LIVENESS_CONFIDENCE_THRESHOLD`. Both conditions (`SUCCEEDED` AND `Confidence >= threshold`) must hold to set `finalStatus = 'PASSED'`. |
| `ReferenceImage.Bytes` | `livenessResult.referenceImage` (Uint8Array) | A high-quality face crop captured by AWS during the challenge. Treated as ground truth for "the live person". Used in Stage 5 and saved as a permanent KYC document via `insertLivenessReferenceImage`. |
| `AuditImages[].Bytes` | `livenessResult.auditImages` | Up to `AuditImagesLimit` (we set 2) frames from the recording. Counted in metadata; can be persisted for review. |
| `Status` (raw) | `liveness.statusMessage` | Stored verbatim in `liveness_metadata`. |

If AWS throws `SessionNotFoundException` (session expired or never completed), the backend marks both `kyc_sessions` and `liveness_verifications` as `FAILED`/`EXPIRED` and responds `410`.

### 3.5 Stage 5 — Liveness Reference Comparison

This is the critical anti-fraud step. Once we have AWS's `ReferenceImage`, we know what the live human looked like. We then compare that image back to the documents on file:

`compareReferenceImage(kycSessionId, referenceImageBytes)` in `faceLiveness.ts`:

1. Look up the user's `kyc_id_hold` document; if present:
   - `compareFaceBytes(referenceImage, idHoldBytes, FACE_MATCH_THRESHOLD)`
   - Persist as `selfie_comparisons` with `compared_to = 'liveness_reference'`.
2. Look up the user's `kyc_id_front` document; if present:
   - `compareFaceBytes(referenceImage, idFrontBytes, FACE_MATCH_ID_THRESHOLD)` — note the **separate** threshold; ID-card photos are usually older and lower quality, so we tolerate a slightly lower similarity here.
   - Persist as `selfie_comparisons` with `compared_to = 'id_front_liveness'`.

The fields consumed are the same as Stage 3 (`FaceMatches[0].Similarity`).

The buffer-zeroing rule applies here too. Because `compareFaceBytes` zeroes both source and target after the call, the code constructs a **fresh `Uint8Array` copy of the reference image** for each comparison.

### 3.6 Stage 6 — Decision Logic

Implemented in `runKyc()` and `processIdentity()` (`backend/src/services/kyc.ts`).

**Pass criteria (all must hold):**

1. **Face match.** Of the comparisons produced (`id_front`, `id_hold`, `liveness_reference`, `id_front_liveness`):
   - If at least 2 comparisons exist → at least 2 must have `passed=true` (≥ `FACE_MATCH_THRESHOLD`).
   - If only 1 exists → that one must pass.
2. **Consistency.** `validateComparisonConsistency()` — the spread between max and min similarity must be ≤ 30 percentage points. A wildly inconsistent set (e.g. 98% on one image, 60% on another) suggests a spoofing attempt and forces failure.
3. **Liveness.** If `REQUIRE_LIVENESS=true`, `Status === 'SUCCEEDED'` AND `Confidence >= LIVENESS_CONFIDENCE_THRESHOLD`.
4. **Critical identity fields extracted.** First name, last name, DOB, ID number, and sex must all be present in the OCR output; missing fields force `FAILED` so the user can retry with clearer photos.
5. **Identity matches declared.** If the user typed their identity manually, `validateDeclaredVsExtracted()` enforces a **100% field match** between OCR and declared values for: ID number, DOB, sex, first name, last name. Any mismatch → `FAILED` with a structured 422 error and a notification email.
6. **No duplicate ID.** `isIdNumberInUse()` blocks reuse of the same ID number across users.
7. **Age sanity check.** Computed age from extracted DOB must be 10 ≤ age ≤ 100.

**Manual-review escalation.** If face similarity is between `70` and `FACE_MATCH_THRESHOLD`, `checkIfShouldFlagForReview()` queues a `LOW_FACE_MATCH_CONFIDENCE` review row instead of an outright failure (this path is opt-in; the default flow is hard pass/fail).

### 3.7 Stage 7 — Persistence

The decision and supporting data are spread across several tables:

| Table | What is written |
|---|---|
| `kyc_sessions.status` | `CREATED` → `PROCESSING` → `PASSED` / `FAILED` |
| `kyc_sessions.notes` | Failure reason on FAILED (e.g. `IDENTITY MISMATCH: ...`) |
| `liveness_verifications` | Per-session row with `aws_session_id`, `status`, `confidence_score`, `confidence_threshold`, `selfie_similarity`, `id_front_similarity`, `liveness_metadata` (JSON: statusMessage + auditImageCount), `verified_at` |
| `selfie_comparisons` | One row per `CompareFaces` call: `compared_to`, `similarity`, `threshold`, `passed`, `selfie_doc_id`, `target_doc_id` |
| `kyc_documents` | New row inserted for the AWS liveness `ReferenceImage` (so reviewers can see it later) |
| `users.kyc_status`, `users.kyc_passed_at`, `users.kyc_valid_until` | Updated on PASS using `KYC_VALIDITY_DAYS` |
| `identities` | Normalised personal data (name, DOB, ID number, etc.) with `verification_source = 'AWS'` and `confidence_score` set to the first face similarity |
| `certificate_registry` | A signed PDF certificate is generated and registered after a successful PASS; original ID images are then deleted |

---

## 4. Reference: AWS Response Field Map

A consolidated view of every AWS response field the application consumes.

### 4.1 `DetectFacesCommand` response

```jsonc
{
  "FaceDetails": [
    {
      "Quality":     { "Brightness": 78.2, "Sharpness": 86.7 },     // → quality.brightness / quality.sharpness
      "Pose":        { "Pitch": 1.2, "Roll": -0.4, "Yaw": 3.1 },     // → quality.pose (rejected if extreme)
      "EyesOpen":    { "Value": true,  "Confidence": 99.1 },         // → quality.eyesOpen (must be true for selfies)
      "MouthOpen":   { "Value": false, "Confidence": 96.8 },         // → quality.mouthOpen (logged)
      "Confidence":  99.99,                                            // → quality.confidence (face certainty)
      "AgeRange":    { "Low": 28, "High": 36 },                       // → quality.ageRange (vs DOB sanity check)
      "Gender":      { "Value": "Male", "Confidence": 99.4 }          // → quality.gender (vs ID gender)
    }
  ]
}
```

### 4.2 `CompareFacesCommand` response

```jsonc
{
  "SourceImageFace": { "Confidence": 99.9 },     // (informational, debug only)
  "FaceMatches": [
    {
      "Similarity": 96.5,                         // → similarity (0–100); compared to FACE_MATCH_THRESHOLD
      "Face": { "Confidence": 99.7 }              // (informational)
    }
  ],
  "UnmatchedFaces": []                             // if FaceMatches empty → similarity=0, passed=false
}
```

The request always sets `SimilarityThreshold` so AWS only returns matches above that bar; we read `FaceMatches[0]?.Similarity ?? 0`.

### 4.3 `CreateFaceLivenessSessionCommand` response

```jsonc
{
  "SessionId": "12345678-1234-1234-1234-123456789012"  // → returned to frontend; persisted in liveness_verifications.aws_session_id
}
```

### 4.4 `GetFaceLivenessSessionResultsCommand` response

```jsonc
{
  "SessionId": "...",
  "Status": "SUCCEEDED",                         // → livenessResult.status (must be SUCCEEDED to pass)
  "Confidence": 92.4,                            // → livenessResult.confidence (≥ LIVENESS_CONFIDENCE_THRESHOLD)
  "ReferenceImage": {
    "Bytes": "<base64 or Buffer>"                // → livenessResult.referenceImage; used for CompareFaces back to ID
  },
  "AuditImages": [
    { "Bytes": "<...>" },
    { "Bytes": "<...>" }                         // → livenessResult.auditImages (count in liveness_metadata)
  ]
}
```

### 4.5 `STS AssumeRoleCommand` response

```jsonc
{
  "Credentials": {
    "AccessKeyId":     "ASIA....",               // → forwarded to frontend (scoped by session policy)
    "SecretAccessKey": "...",                    // → forwarded to frontend
    "SessionToken":    "...",                    // → forwarded to frontend
    "Expiration":      "2026-04-23T12:34:56Z"    // → forwarded as ISO string; frontend builds Date for Amplify
  }
}
```

The frontend's session credentials are returned only after a **second** `AssumeRole` call that includes an inline `Policy` allowing only `rekognition:StartFaceLivenessSession`. This is the key defence against credential exfiltration via XSS.

---

## 5. Threshold Tuning Cheat Sheet

| Stage | Variable | Default | When to lower | When to raise |
|---|---|---|---|---|
| Selfie ↔ ID front, ID hold | `FACE_MATCH_THRESHOLD` | 85 | Too many false rejects on legitimate users | Compliance team requests stricter matching |
| Liveness reference ↔ ID front | `FACE_MATCH_ID_THRESHOLD` | 85 | ID photos are old/low-res, causing false rejects | If you observe spoofing where attackers hold up someone else's ID |
| Liveness pass | `LIVENESS_CONFIDENCE_THRESHOLD` | 80 | Real users in poor lighting are blocked | Spoofing attempts (printed photos, video replay) are slipping through |
| Manual-review band | hard-coded 70 → `FACE_MATCH_THRESHOLD` | — | Increase the floor (currently 70) to send fewer borderline cases for manual review | Lower the floor to widen the manual-review band |
| Comparison spread | hard-coded 30 pp | — | If legitimate variance between selfie/ID photos is high (e.g. years-old IDs) | If you see attackers passing one comparison but failing another |

All thresholds can be overridden at runtime via `aws_config` without redeploying the backend.

---

## 6. Operational Notes

- **Credential rotation.** Insert a new row into `aws_credentials` with `is_active=1` and call `refreshAwsClients()` (or wait ≤ 5 minutes for the cache to expire). Old credentials remain decryptable for audit purposes.
- **Region.** `getRegion()` reads from `aws_credentials.region` first, then `AWS_REGION`. Rekognition Face Liveness must be invoked in a region that supports it (e.g. `us-east-1`, `us-west-2`, `eu-west-1`).
- **Cost.** Each successful KYC consumes ~7 Rekognition calls: `2 × DetectFaces + 3 × CompareFaces + CreateFaceLivenessSession + GetFaceLivenessSessionResults`. The liveness session itself is the dominant cost (~$0.025–$0.03 per session).
- **Memory hygiene.** All face byte buffers are zeroed (`Uint8Array.fill(0)`) immediately after the AWS call returns. Reference image bytes are never logged.
- **Bypass mode.** Setting `LIVENESS_MODE=heuristic` (or `BYPASS_LIVELINESS=true`) skips AWS entirely and inserts a synthetic `PASSED` record with `confidence=100` — only intended for local/dev environments.
- **Debug mode.** When `KYC_DEBUG=true`, raw `DetectFaces`, `CompareFaces`, and `GetFaceLivenessSessionResults` responses are written to `storage/rekog-*.json` for offline inspection.

---

## 7. End-to-End Sequence (Happy Path)

```
User                Frontend                  Backend                            AWS
 │                     │                         │                                 │
 │  start KYC         │                         │                                 │
 │────────────────────►│  POST /kyc/liveness/start                                 │
 │                     │────────────────────────►│  STS AssumeRole (creation)      │
 │                     │                         │────────────────────────────────►│
 │                     │                         │◄──── temp creds ────────────────│
 │                     │                         │  CreateFaceLivenessSession      │
 │                     │                         │────────────────────────────────►│
 │                     │                         │◄──── { SessionId } ─────────────│
 │                     │                         │  STS AssumeRole (scoped policy) │
 │                     │                         │────────────────────────────────►│
 │                     │                         │◄──── scoped temp creds ─────────│
 │                     │◄── { sessionId, creds, kycSessionId } ───────             │
 │                     │  StartFaceLivenessSession (WebSocket, with creds)         │
 │                     │──────────────────────────────────────────────────────────►│
 │   challenge         │                                                           │
 │◄────────────────────│                                                           │
 │   video frames      │                                                           │
 │────────────────────►│──────────────────────────────────────────────────────────►│
 │                     │  onAnalysisComplete                                       │
 │                     │  GET /kyc/liveness/{kycSessionId}/result                  │
 │                     │────────────────────────►│  GetFaceLivenessSessionResults  │
 │                     │                         │────────────────────────────────►│
 │                     │                         │◄── Status, Confidence, RefImg ──│
 │                     │                         │  CompareFaces (refImg vs id_hold)
 │                     │                         │────────────────────────────────►│
 │                     │                         │◄── FaceMatches[0].Similarity ───│
 │                     │                         │  CompareFaces (refImg vs id_front)
 │                     │                         │────────────────────────────────►│
 │                     │                         │◄── FaceMatches[0].Similarity ───│
 │                     │                         │  Persist liveness_verifications,│
 │                     │                         │  selfie_comparisons,            │
 │                     │                         │  update kyc_sessions.status     │
 │                     │◄── { status: PASSED, confidence, similarities } ──        │
 │   continue KYC      │                         │                                 │
 │◄────────────────────│                                                           │
```

---

**See also:** `docs/AWS_IAM_LIVENESS_SETUP.md` (step-by-step IAM setup), `docs/AWS_REKOGNITION_SERVICES.md` (API summary), `docs/DEPLOYMENT_LIVENESS.md` (deployment runbook).
