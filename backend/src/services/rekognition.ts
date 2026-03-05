import { DetectFacesCommand, CompareFacesCommand } from '@aws-sdk/client-rekognition';
import { getRekognition } from '../config/aws';
import type { FileRef } from '../storage/FileSource';
import { getFileSource } from '../storage';
import fsNode from 'fs';
import path from 'path';
import { config } from '../config/config';

export const MAX_SYNC_BYTES = 15 * 1024 * 1024; // 15MB

export function guardSyncSize(bytes: Uint8Array) {
  if (bytes.byteLength > MAX_SYNC_BYTES) {
    const mb = (bytes.byteLength / (1024 * 1024)).toFixed(2);
    throw Object.assign(new Error(`file_too_large: ${mb}MB`), { code: 'file_too_large' });
  }
}

export async function detectFaceQuality(imageRef: FileRef) {
  const bytes = await getFileSource().getBytes(imageRef);
  guardSyncSize(bytes);
  const rekognition = await getRekognition();
  const out = await rekognition.send(new DetectFacesCommand({
    Image: { Bytes: bytes },
    Attributes: ['ALL'],
  }));
  if (config.kyc.debug) {
    // eslint-disable-next-line no-console
    console.log('[KYC_DEBUG] Rekognition DetectFaces raw:', JSON.stringify(out, null, 2));
    try {
      const p = path.join(process.cwd(), 'storage', `rekog-detectfaces-${Date.now()}.json`);
      fsNode.writeFileSync(p, JSON.stringify(out, null, 2), 'utf8');
    } catch {}
  }
  // Zero buffer to avoid lingering biometric data in memory
  bytes.fill(0);
  const face = out.FaceDetails?.[0];
  return {
    hasFace: !!face,
    quality: face
      ? {
          brightness: face.Quality?.Brightness,
          sharpness: face.Quality?.Sharpness,
          pose: face.Pose,
          eyesOpen: face.EyesOpen?.Value,
          mouthOpen: face.MouthOpen?.Value,
          confidence: face.Confidence,
          ageRange: face.AgeRange,
          gender: face.Gender,
        }
      : null,
  };
}

export async function compareFaces(selfieRef: FileRef, idRef: FileRef, threshold: number) {
  const fs = getFileSource();
  const [selfie, idImg] = await Promise.all([fs.getBytes(selfieRef), fs.getBytes(idRef)]);
  guardSyncSize(selfie);
  guardSyncSize(idImg);
  const rekognition = await getRekognition();
  const out = await rekognition.send(
    new CompareFacesCommand({
      SourceImage: { Bytes: selfie },
      TargetImage: { Bytes: idImg },
      SimilarityThreshold: threshold,
    })
  );
  if (config.kyc.debug) {
    // eslint-disable-next-line no-console
    console.log('[KYC_DEBUG] Rekognition CompareFaces raw:', JSON.stringify(out, null, 2));
    try {
      const p = path.join(process.cwd(), 'storage', `rekog-compare-${Date.now()}.json`);
      fsNode.writeFileSync(p, JSON.stringify(out, null, 2), 'utf8');
    } catch {}
  }
  // Zero buffers immediately after use
  selfie.fill(0);
  idImg.fill(0);
  const match = out.FaceMatches?.[0];
  const similarity = match?.Similarity ?? 0;
  return {
    similarity,
    passed: similarity >= threshold,
  };
}

/**
 * Compare two face images provided as raw byte arrays directly.
 * Use this instead of compareFaceBytesToLocal when images come from DB file_content.
 */
export async function compareFaceBytes(
  sourceBytes: Uint8Array,
  targetBytes: Uint8Array,
  threshold: number
) {
  guardSyncSize(sourceBytes);
  guardSyncSize(targetBytes);
  const rekognition = await getRekognition();
  const out = await rekognition.send(
    new CompareFacesCommand({
      SourceImage: { Bytes: sourceBytes },
      TargetImage: { Bytes: targetBytes },
      SimilarityThreshold: threshold,
    })
  );
  if (config.kyc.debug) {
    // eslint-disable-next-line no-console
    console.log('[KYC_DEBUG] Rekognition CompareFaceBytes raw:', JSON.stringify(out, null, 2));
    try {
      const p = path.join(process.cwd(), 'storage', `rekog-compare-bytes-${Date.now()}.json`);
      fsNode.writeFileSync(p, JSON.stringify(out, null, 2), 'utf8');
    } catch {}
  }
  // Zero buffers to avoid lingering biometric data in memory
  sourceBytes.fill(0);
  targetBytes.fill(0);
  const match = out.FaceMatches?.[0];
  const similarity = match?.Similarity ?? 0;
  return { similarity, passed: similarity >= threshold };
}

export async function compareFaceBytesToLocal(
  sourceBytes: Uint8Array,
  targetLocalPath: string,
  threshold: number
) {
  const fs = getFileSource();
  const targetBytes = await fs.getBytes({ kind: 'local', path: targetLocalPath });
  guardSyncSize(sourceBytes);
  guardSyncSize(targetBytes);
  const rekognition = await getRekognition(); // Fixed: use async getter
  const out = await rekognition.send(
    new CompareFacesCommand({
      SourceImage: { Bytes: sourceBytes },
      TargetImage: { Bytes: targetBytes },
      SimilarityThreshold: threshold,
    })
  );
  if (config.kyc.debug) {
    // eslint-disable-next-line no-console
    console.log('[KYC_DEBUG] Rekognition CompareFaces(bytes->local) raw:', JSON.stringify(out, null, 2));
    try {
      const p = path.join(process.cwd(), 'storage', `rekog-compare-local-${Date.now()}.json`);
      fsNode.writeFileSync(p, JSON.stringify(out, null, 2), 'utf8');
    } catch {}
  }
  // Zero buffers immediately after use
  targetBytes.fill(0);
  const match = out.FaceMatches?.[0];
  const similarity = match?.Similarity ?? 0;
  return { similarity, passed: similarity >= threshold };
}


