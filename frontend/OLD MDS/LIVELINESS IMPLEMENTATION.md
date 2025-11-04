# Frontend Liveliness Check Implementation Guide

This guide provides a complete implementation for integrating AWS Face Liveness checks into your frontend application.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Installation & Setup](#installation--setup)
3. [Core Implementation](#core-implementation)
4. [React Component Example](#react-component-example)
5. [Vue.js Component Example](#vuejs-component-example)
6. [Vanilla JavaScript Example](#vanilla-javascript-example)
7. [Error Handling](#error-handling)
8. [Testing & Debugging](#testing--debugging)
9. [Security Considerations](#security-considerations)
10. [Troubleshooting](#troubleshooting)

---

## Prerequisites

### Required Dependencies
```bash
npm install @aws-sdk/client-rekognition
# OR
yarn add @aws-sdk/client-rekognition
```

### Browser Requirements
- **HTTPS Required**: AWS Rekognition requires HTTPS for camera access
- **Modern Browser**: Chrome 60+, Firefox 55+, Safari 11+, Edge 79+
- **Camera Access**: User must grant camera permissions
- **WebRTC Support**: Required for video streaming

### Backend Configuration
Ensure your backend has these environment variables configured:
```bash
AWS_ACCESS_KEY_ID=your_access_key
AWS_SECRET_ACCESS_KEY=your_secret_key
AWS_REGION=us-east-1
LIVENESS_S3_BUCKET=your-bucket-name
LIVENESS_STS_ROLE_ARN=arn:aws:iam::account:role/liveliness-role
LIVENESS_CREDS_TTL_MIN=15
LIVENESS_PASS_THRESHOLD=80
```

---

## Installation & Setup

### 1. Install AWS SDK
```bash
npm install @aws-sdk/client-rekognition
```

### 2. Create Liveliness Service
Create a service file to handle all liveliness operations:

```typescript
// services/livelinessService.ts
import { 
  RekognitionClient, 
  StartFaceLivenessSessionCommand,
  GetFaceLivenessSessionResultsCommand 
} from '@aws-sdk/client-rekognition';

export interface LivelinessCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken: string;
  expiration: string;
}

export interface LivelinessSessionResponse {
  kycSessionId: number;
  awsSessionId: string;
  region: string;
  credentials: LivelinessCredentials;
  reused: boolean;
}

export interface LivelinessResult {
  status: 'PASSED' | 'FAILED' | 'PROCESSING';
  liveness: {
    status: string;
    confidence: number | null;
    threshold: number;
  };
  similaritySelfie: number | null;
  similarityIdFront: number | null;
}

export class LivelinessService {
  private rekognitionClient: RekognitionClient | null = null;
  private sessionId: string | null = null;
  private sessionToken: string | null = null;

  /**
   * Initialize AWS Rekognition client with temporary credentials
   */
  async initializeClient(credentials: LivelinessCredentials, region: string): Promise<void> {
    this.rekognitionClient = new RekognitionClient({
      region,
      credentials: {
        accessKeyId: credentials.accessKeyId,
        secretAccessKey: credentials.secretAccessKey,
        sessionToken: credentials.sessionToken,
      },
    });
  }

  /**
   * Start a new liveliness session (user-scoped, no application required)
   */
  async startSession(): Promise<LivelinessSessionResponse> {
    const response = await fetch('/kyc/liveness/start', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.getAuthToken()}`,
      },
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`Failed to start liveliness session: ${error.error}`);
    }

    const data: LivelinessSessionResponse = await response.json();
    this.sessionId = data.awsSessionId;
    
    await this.initializeClient(data.credentials, data.region);
    return data;
  }

  /**
   * Start the actual AWS Face Liveness session
   */
  async startFaceLivenessSession(): Promise<string> {
    if (!this.rekognitionClient || !this.sessionId) {
      throw new Error('Client not initialized or session ID missing');
    }

    const command = new StartFaceLivenessSessionCommand({
      SessionId: this.sessionId,
    });

    const response = await this.rekognitionClient.send(command);
    this.sessionToken = response.SessionId || '';
    return this.sessionToken;
  }

  /**
   * Get liveliness results from backend
   */
  async getResults(kycSessionId: number): Promise<LivelinessResult> {
    const response = await fetch(`/kyc/liveness/${kycSessionId}/result`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${this.getAuthToken()}`,
      },
    });

    if (!response.ok) {
      const error = await response.json();
      
      // Handle session expiration specifically
      if (response.status === 410 && error.error === 'session_expired') {
        throw new Error('SESSION_EXPIRED');
      }
      
      throw new Error(`Failed to get liveliness results: ${error.error}`);
    }

    return await response.json();
  }

  /**
   * Poll for results until completion
   */
  async pollResults(
    kycSessionId: number,
    onProgress?: (result: LivelinessResult) => void,
    maxAttempts: number = 30,
    intervalMs: number = 2000
  ): Promise<LivelinessResult> {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const result = await this.getResults(kycSessionId);
        
        if (onProgress) {
          onProgress(result);
        }

        if (result.status === 'PASSED' || result.status === 'FAILED') {
          return result;
        }

        // Wait before next poll
        await new Promise(resolve => setTimeout(resolve, intervalMs));
      } catch (error: any) {
        if (error.message === 'SESSION_EXPIRED') {
          throw new Error('Liveliness session expired. Please start a new session.');
        }
        throw error;
      }
    }

    throw new Error('Liveliness check timed out');
  }

  private getAuthToken(): string {
    // Implement your token retrieval logic
    return localStorage.getItem('authToken') || '';
  }
}
```

---

## Core Implementation

### 1. Camera Access & Video Stream

```typescript
// utils/cameraUtils.ts
export class CameraManager {
  private stream: MediaStream | null = null;
  private videoElement: HTMLVideoElement | null = null;

  /**
   * Request camera access and start video stream
   */
  async startCamera(videoElement: HTMLVideoElement): Promise<void> {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user', // Front camera
        },
        audio: false,
      });

      this.videoElement = videoElement;
      videoElement.srcObject = this.stream;
      
      return new Promise((resolve, reject) => {
        videoElement.onloadedmetadata = () => {
          videoElement.play();
          resolve();
        };
        videoElement.onerror = reject;
      });
    } catch (error) {
      throw new Error(`Camera access failed: ${error.message}`);
    }
  }

  /**
   * Stop camera stream
   */
  stopCamera(): void {
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }
    if (this.videoElement) {
      this.videoElement.srcObject = null;
      this.videoElement = null;
    }
  }

  /**
   * Check if camera is available
   */
  static async isCameraAvailable(): Promise<boolean> {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.some(device => device.kind === 'videoinput');
    } catch {
      return false;
    }
  }
}
```

### 2. Liveliness Session Management

```typescript
// utils/livelinessSession.ts
export class LivelinessSessionManager {
  private service: LivelinessService;
  private cameraManager: CameraManager;
  private isActive: boolean = false;
  private kycSessionId: number | null = null;

  constructor() {
    this.service = new LivelinessService();
    this.cameraManager = new CameraManager();
  }

  /**
   * Complete liveliness check flow (user-scoped, no application required)
   */
  async performLivelinessCheck(
    videoElement: HTMLVideoElement,
    onProgress?: (status: string, confidence?: number) => void
  ): Promise<LivelinessResult> {
    try {
      this.isActive = true;

      // Step 1: Start camera
      onProgress?.('Starting camera...');
      await this.cameraManager.startCamera(videoElement);

      // Step 2: Initialize liveliness session
      onProgress?.('Initializing liveliness session...');
      const sessionData = await this.service.startSession();
      this.kycSessionId = sessionData.kycSessionId;

      // Step 3: Start AWS Face Liveness session
      onProgress?.('Starting face detection...');
      const sessionToken = await this.service.startFaceLivenessSession();

      // Step 4: Poll for results
      onProgress?.('Processing liveliness check...');
      const result = await this.service.pollResults(this.kycSessionId, (progress) => {
        onProgress?.('Processing...', progress.liveness.confidence || undefined);
      });

      return result;
    } finally {
      this.isActive = false;
      this.cameraManager.stopCamera();
    }
  }

  /**
   * Cancel ongoing liveliness check
   */
  cancel(): void {
    this.isActive = false;
    this.cameraManager.stopCamera();
  }

  get active(): boolean {
    return this.isActive;
  }
}
```

---

## React Component Example

```tsx
// components/LivelinessCheck.tsx
import React, { useState, useRef, useEffect } from 'react';
import { LivelinessSessionManager } from '../utils/livelinessSession';
import { CameraManager } from '../utils/cameraUtils';

interface LivelinessCheckProps {
  onComplete: (result: any) => void;
  onError: (error: Error) => void;
}

export const LivelinessCheck: React.FC<LivelinessCheckProps> = ({
  onComplete,
  onError,
}) => {
  const [status, setStatus] = useState<string>('idle');
  const [confidence, setConfidence] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cameraAvailable, setCameraAvailable] = useState<boolean>(false);
  
  const videoRef = useRef<HTMLVideoElement>(null);
  const sessionManagerRef = useRef<LivelinessSessionManager | null>(null);

  useEffect(() => {
    // Check camera availability on mount
    CameraManager.isCameraAvailable().then(setCameraAvailable);
    
    return () => {
      // Cleanup on unmount
      if (sessionManagerRef.current) {
        sessionManagerRef.current.cancel();
      }
    };
  }, []);

  const handleStartLiveliness = async () => {
    if (!videoRef.current) {
      setError('Video element not available');
      return;
    }

    try {
      setError(null);
      setStatus('starting');
      
      const sessionManager = new LivelinessSessionManager();
      sessionManagerRef.current = sessionManager;

      const result = await sessionManager.performLivelinessCheck(
        videoRef.current,
        (status, conf) => {
          setStatus(status);
          if (conf !== undefined) {
            setConfidence(conf);
          }
        }
      );

      setStatus('completed');
      onComplete(result);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      setError(errorMessage);
      setStatus('error');
      onError(err as Error);
    }
  };

  const handleCancel = () => {
    if (sessionManagerRef.current) {
      sessionManagerRef.current.cancel();
      setStatus('cancelled');
    }
  };

  if (!cameraAvailable) {
    return (
      <div className="liveliness-check">
        <div className="error">
          <h3>Camera Not Available</h3>
          <p>Your device does not have a camera or camera access is not available.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="liveliness-check">
      <div className="video-container">
        <video
          ref={videoRef}
          className="liveliness-video"
          autoPlay
          playsInline
          muted
        />
      </div>

      <div className="status-container">
        <div className="status">
          <strong>Status:</strong> {status}
        </div>
        {confidence !== null && (
          <div className="confidence">
            <strong>Confidence:</strong> {Math.round(confidence)}%
          </div>
        )}
        {error && (
          <div className="error">
            <strong>Error:</strong> {error}
          </div>
        )}
      </div>

      <div className="controls">
        {status === 'idle' && (
          <button 
            onClick={handleStartLiveliness}
            className="btn btn-primary"
          >
            Start Liveliness Check
          </button>
        )}
        
        {(status === 'starting' || status === 'Processing...') && (
          <button 
            onClick={handleCancel}
            className="btn btn-secondary"
          >
            Cancel
          </button>
        )}
      </div>

      <div className="instructions">
        <h4>Instructions:</h4>
        <ul>
          <li>Ensure good lighting</li>
          <li>Look directly at the camera</li>
          <li>Follow the on-screen prompts</li>
          <li>Keep your face centered in the frame</li>
        </ul>
      </div>
    </div>
  );
};
```

### React Styles

```css
/* styles/liveliness.css */
.liveliness-check {
  max-width: 600px;
  margin: 0 auto;
  padding: 20px;
}

.video-container {
  position: relative;
  width: 100%;
  max-width: 500px;
  margin: 0 auto 20px;
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
}

.liveliness-video {
  width: 100%;
  height: auto;
  display: block;
}

.status-container {
  margin-bottom: 20px;
  padding: 15px;
  background-color: #f8f9fa;
  border-radius: 8px;
}

.status, .confidence, .error {
  margin-bottom: 8px;
}

.error {
  color: #dc3545;
}

.controls {
  text-align: center;
  margin-bottom: 20px;
}

.btn {
  padding: 12px 24px;
  border: none;
  border-radius: 6px;
  font-size: 16px;
  cursor: pointer;
  transition: background-color 0.2s;
}

.btn-primary {
  background-color: #007bff;
  color: white;
}

.btn-primary:hover {
  background-color: #0056b3;
}

.btn-secondary {
  background-color: #6c757d;
  color: white;
}

.btn-secondary:hover {
  background-color: #545b62;
}

.instructions {
  background-color: #e9ecef;
  padding: 15px;
  border-radius: 8px;
}

.instructions h4 {
  margin-top: 0;
  margin-bottom: 10px;
}

.instructions ul {
  margin: 0;
  padding-left: 20px;
}
```

---

## Vue.js Component Example

```vue
<!-- components/LivelinessCheck.vue -->
<template>
  <div class="liveliness-check">
    <div class="video-container">
      <video
        ref="videoElement"
        class="liveliness-video"
        autoplay
        playsinline
        muted
      />
    </div>

    <div class="status-container">
      <div class="status">
        <strong>Status:</strong> {{ status }}
      </div>
      <div v-if="confidence !== null" class="confidence">
        <strong>Confidence:</strong> {{ Math.round(confidence) }}%
      </div>
      <div v-if="error" class="error">
        <strong>Error:</strong> {{ error }}
      </div>
    </div>

    <div class="controls">
      <button
        v-if="status === 'idle'"
        @click="startLiveliness"
        class="btn btn-primary"
      >
        Start Liveliness Check
      </button>
      
      <button
        v-if="status === 'starting' || status === 'Processing...'"
        @click="cancelLiveliness"
        class="btn btn-secondary"
      >
        Cancel
      </button>
    </div>

    <div class="instructions">
      <h4>Instructions:</h4>
      <ul>
        <li>Ensure good lighting</li>
        <li>Look directly at the camera</li>
        <li>Follow the on-screen prompts</li>
        <li>Keep your face centered in the frame</li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';
import { LivelinessSessionManager } from '../utils/livelinessSession';
import { CameraManager } from '../utils/cameraUtils';

interface Props {
  // No applicationId needed - liveliness is user-scoped
}

interface Emits {
  (e: 'complete', result: any): void;
  (e: 'error', error: Error): void;
}

const props = defineProps<Props>();
const emit = defineEmits<Emits>();

const status = ref<string>('idle');
const confidence = ref<number | null>(null);
const error = ref<string | null>(null);
const cameraAvailable = ref<boolean>(false);

const videoElement = ref<HTMLVideoElement | null>(null);
let sessionManager: LivelinessSessionManager | null = null;

onMounted(async () => {
  cameraAvailable.value = await CameraManager.isCameraAvailable();
});

onUnmounted(() => {
  if (sessionManager) {
    sessionManager.cancel();
  }
});

const startLiveliness = async () => {
  if (!videoElement.value) {
    error.value = 'Video element not available';
    return;
  }

  try {
    error.value = null;
    status.value = 'starting';
    
    sessionManager = new LivelinessSessionManager();

    const result = await sessionManager.performLivelinessCheck(
      videoElement.value,
      (statusText, conf) => {
        status.value = statusText;
        if (conf !== undefined) {
          confidence.value = conf;
        }
      }
    );

    status.value = 'completed';
    emit('complete', result);
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    error.value = errorMessage;
    status.value = 'error';
    emit('error', err as Error);
  }
};

const cancelLiveliness = () => {
  if (sessionManager) {
    sessionManager.cancel();
    status.value = 'cancelled';
  }
};
</script>

<style scoped>
/* Same styles as React example */
.liveliness-check {
  max-width: 600px;
  margin: 0 auto;
  padding: 20px;
}

.video-container {
  position: relative;
  width: 100%;
  max-width: 500px;
  margin: 0 auto 20px;
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
}

.liveliness-video {
  width: 100%;
  height: auto;
  display: block;
}

.status-container {
  margin-bottom: 20px;
  padding: 15px;
  background-color: #f8f9fa;
  border-radius: 8px;
}

.status, .confidence, .error {
  margin-bottom: 8px;
}

.error {
  color: #dc3545;
}

.controls {
  text-align: center;
  margin-bottom: 20px;
}

.btn {
  padding: 12px 24px;
  border: none;
  border-radius: 6px;
  font-size: 16px;
  cursor: pointer;
  transition: background-color 0.2s;
}

.btn-primary {
  background-color: #007bff;
  color: white;
}

.btn-primary:hover {
  background-color: #0056b3;
}

.btn-secondary {
  background-color: #6c757d;
  color: white;
}

.btn-secondary:hover {
  background-color: #545b62;
}

.instructions {
  background-color: #e9ecef;
  padding: 15px;
  border-radius: 8px;
}

.instructions h4 {
  margin-top: 0;
  margin-bottom: 10px;
}

.instructions ul {
  margin: 0;
  padding-left: 20px;
}
</style>
```

---

## Vanilla JavaScript Example

```html
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Liveliness Check</title>
    <style>
        /* Same styles as React example */
        .liveliness-check {
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
        }
        .video-container {
            position: relative;
            width: 100%;
            max-width: 500px;
            margin: 0 auto 20px;
            border-radius: 8px;
            overflow: hidden;
            box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
        }
        .liveliness-video {
            width: 100%;
            height: auto;
            display: block;
        }
        .status-container {
            margin-bottom: 20px;
            padding: 15px;
            background-color: #f8f9fa;
            border-radius: 8px;
        }
        .status, .confidence, .error {
            margin-bottom: 8px;
        }
        .error {
            color: #dc3545;
        }
        .controls {
            text-align: center;
            margin-bottom: 20px;
        }
        .btn {
            padding: 12px 24px;
            border: none;
            border-radius: 6px;
            font-size: 16px;
            cursor: pointer;
            transition: background-color 0.2s;
        }
        .btn-primary {
            background-color: #007bff;
            color: white;
        }
        .btn-primary:hover {
            background-color: #0056b3;
        }
        .btn-secondary {
            background-color: #6c757d;
            color: white;
        }
        .btn-secondary:hover {
            background-color: #545b62;
        }
        .instructions {
            background-color: #e9ecef;
            padding: 15px;
            border-radius: 8px;
        }
        .instructions h4 {
            margin-top: 0;
            margin-bottom: 10px;
        }
        .instructions ul {
            margin: 0;
            padding-left: 20px;
        }
    </style>
</head>
<body>
    <div class="liveliness-check">
        <div class="video-container">
            <video id="livelinessVideo" class="liveliness-video" autoplay playsinline muted></video>
        </div>

        <div class="status-container">
            <div class="status">
                <strong>Status:</strong> <span id="status">idle</span>
            </div>
            <div class="confidence" id="confidenceContainer" style="display: none;">
                <strong>Confidence:</strong> <span id="confidence">0</span>%
            </div>
            <div class="error" id="errorContainer" style="display: none;">
                <strong>Error:</strong> <span id="error"></span>
            </div>
        </div>

        <div class="controls">
            <button id="startBtn" class="btn btn-primary">Start Liveliness Check</button>
            <button id="cancelBtn" class="btn btn-secondary" style="display: none;">Cancel</button>
        </div>

        <div class="instructions">
            <h4>Instructions:</h4>
            <ul>
                <li>Ensure good lighting</li>
                <li>Look directly at the camera</li>
                <li>Follow the on-screen prompts</li>
                <li>Keep your face centered in the frame</li>
            </ul>
        </div>
    </div>

    <script type="module">
        import { LivelinessService } from './services/livelinessService.js';
        import { CameraManager } from './utils/cameraUtils.js';

        class LivelinessCheckApp {
            constructor() {
                this.service = new LivelinessService();
                this.cameraManager = new CameraManager();
                this.sessionManager = null;
                
                this.initializeElements();
                this.bindEvents();
                this.checkCameraAvailability();
            }

            initializeElements() {
                this.videoElement = document.getElementById('livelinessVideo');
                this.statusElement = document.getElementById('status');
                this.confidenceElement = document.getElementById('confidence');
                this.confidenceContainer = document.getElementById('confidenceContainer');
                this.errorElement = document.getElementById('error');
                this.errorContainer = document.getElementById('errorContainer');
                this.startBtn = document.getElementById('startBtn');
                this.cancelBtn = document.getElementById('cancelBtn');
            }

            bindEvents() {
                this.startBtn.addEventListener('click', () => this.startLiveliness());
                this.cancelBtn.addEventListener('click', () => this.cancelLiveliness());
            }

            async checkCameraAvailability() {
                try {
                    const available = await CameraManager.isCameraAvailable();
                    if (!available) {
                        this.showError('Camera not available on this device');
                        this.startBtn.disabled = true;
                    }
                } catch (error) {
                    this.showError('Failed to check camera availability');
                    this.startBtn.disabled = true;
                }
            }

            async startLiveliness() {
                try {
                    this.clearError();
                    this.updateStatus('starting');
                    this.toggleButtons(true);

                    // Start camera
                    await this.cameraManager.startCamera(this.videoElement);

                    // Start liveliness session
                    this.updateStatus('Initializing liveliness session...');
                    const sessionData = await this.service.startSession();

                    // Start AWS Face Liveness session
                    this.updateStatus('Starting face detection...');
                    await this.service.startFaceLivenessSession();

                    // Poll for results
                    this.updateStatus('Processing liveliness check...');
                    const result = await this.service.pollResults(sessionData.kycSessionId, (progress) => {
                        this.updateStatus('Processing...');
                        if (progress.liveness.confidence !== null) {
                            this.updateConfidence(progress.liveness.confidence);
                        }
                    });

                    this.updateStatus('completed');
                    this.handleSuccess(result);
                } catch (error) {
                    this.updateStatus('error');
                    this.showError(error.message);
                    this.handleError(error);
                } finally {
                    this.toggleButtons(false);
                    this.cameraManager.stopCamera();
                }
            }

            cancelLiveliness() {
                if (this.sessionManager) {
                    this.sessionManager.cancel();
                }
                this.updateStatus('cancelled');
                this.toggleButtons(false);
                this.cameraManager.stopCamera();
            }

            updateStatus(status) {
                this.statusElement.textContent = status;
            }

            updateConfidence(confidence) {
                this.confidenceElement.textContent = Math.round(confidence);
                this.confidenceContainer.style.display = 'block';
            }

            showError(message) {
                this.errorElement.textContent = message;
                this.errorContainer.style.display = 'block';
            }

            clearError() {
                this.errorContainer.style.display = 'none';
                this.confidenceContainer.style.display = 'none';
            }

            toggleButtons(processing) {
                this.startBtn.style.display = processing ? 'none' : 'inline-block';
                this.cancelBtn.style.display = processing ? 'inline-block' : 'none';
            }

            handleSuccess(result) {
                console.log('Liveliness check completed:', result);
                // Handle success - redirect, show success message, etc.
                alert(`Liveliness check ${result.status}! Confidence: ${result.liveness.confidence}%`);
            }

            handleError(error) {
                console.error('Liveliness check failed:', error);
                // Handle error - show error message, retry option, etc.
            }
        }

        // Initialize the app when DOM is loaded
        document.addEventListener('DOMContentLoaded', () => {
            new LivelinessCheckApp();
        });
    </script>
</body>
</html>
```

---

## Error Handling

### Common Error Scenarios

```typescript
// utils/errorHandler.ts
export class LivelinessErrorHandler {
  static handleError(error: any): string {
    if (error.name === 'NotAllowedError') {
      return 'Camera access denied. Please allow camera access and try again.';
    }
    
    if (error.name === 'NotFoundError') {
      return 'No camera found on this device.';
    }
    
    if (error.name === 'NotSupportedError') {
      return 'Camera not supported on this device.';
    }
    
    if (error.name === 'NotReadableError') {
      return 'Camera is already in use by another application.';
    }
    
    if (error.message.includes('kyc_start_failed')) {
      return 'Failed to start liveliness session. Please try again.';
    }
    
    if (error.message.includes('session_not_found')) {
      return 'Liveliness session not found. Please start a new session.';
    }
    
    if (error.message.includes('kyc_result_failed')) {
      return 'Failed to get liveliness results. Please try again.';
    }
    
    return 'An unexpected error occurred. Please try again.';
  }

  static isRetryableError(error: any): boolean {
    const retryableErrors = [
      'kyc_start_failed',
      'kyc_result_failed',
      'NetworkError',
      'TimeoutError'
    ];
    
    return retryableErrors.some(errorType => 
      error.message?.includes(errorType) || error.name === errorType
    );
  }
}
```

### Retry Logic

```typescript
// utils/retryUtils.ts
export class RetryManager {
  static async withRetry<T>(
    operation: () => Promise<T>,
    maxRetries: number = 3,
    delayMs: number = 1000
  ): Promise<T> {
    let lastError: Error;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await operation();
      } catch (error) {
        lastError = error as Error;
        
        if (attempt === maxRetries || !LivelinessErrorHandler.isRetryableError(error)) {
          throw error;
        }
        
        // Wait before retry
        await new Promise(resolve => setTimeout(resolve, delayMs * attempt));
      }
    }
    
    throw lastError!;
  }
}
```

---

## Testing & Debugging

### Test Environment Setup

```typescript
// tests/liveliness.test.ts
import { LivelinessService } from '../services/livelinessService';
import { CameraManager } from '../utils/cameraUtils';

describe('LivelinessService', () => {
  let service: LivelinessService;
  
  beforeEach(() => {
    service = new LivelinessService();
  });

  test('should initialize client with credentials', async () => {
    const credentials = {
      accessKeyId: 'test-key',
      secretAccessKey: 'test-secret',
      sessionToken: 'test-token',
      expiration: new Date().toISOString(),
    };
    
    await service.initializeClient(credentials, 'us-east-1');
    expect(service['rekognitionClient']).toBeDefined();
  });

  test('should handle session start failure', async () => {
    // Mock fetch to return error
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      json: () => Promise.resolve({ error: 'application_not_found' }),
    });

    await expect(service.startSession(999)).rejects.toThrow();
  });
});

describe('CameraManager', () => {
  test('should check camera availability', async () => {
    const available = await CameraManager.isCameraAvailable();
    expect(typeof available).toBe('boolean');
  });
});
```

### Debug Mode

```typescript
// utils/debugUtils.ts
export class LivelinessDebugger {
  private static debugMode: boolean = false;

  static enableDebug(): void {
    this.debugMode = true;
    console.log('🐛 Liveliness debugging enabled');
  }

  static disableDebug(): void {
    this.debugMode = false;
  }

  static log(message: string, data?: any): void {
    if (this.debugMode) {
      console.log(`[Liveliness Debug] ${message}`, data);
    }
  }

  static error(message: string, error: any): void {
    if (this.debugMode) {
      console.error(`[Liveliness Debug] ${message}`, error);
    }
  }
}

// Usage in service
export class LivelinessService {
  async startSession(applicationId: number): Promise<LivelinessSessionResponse> {
    LivelinessDebugger.log('Starting liveliness session', { applicationId });
    
    try {
      const response = await fetch('/kyc/liveness/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
        body: JSON.stringify({ applicationId }),
      });

      LivelinessDebugger.log('Session start response', { 
        status: response.status, 
        ok: response.ok 
      });

      if (!response.ok) {
        const error = await response.json();
        LivelinessDebugger.error('Session start failed', error);
        throw new Error(`Failed to start liveliness session: ${error.error}`);
      }

      const data: LivelinessSessionResponse = await response.json();
      LivelinessDebugger.log('Session created', { 
        sessionId: data.sessionId,
        region: data.region 
      });

      return data;
    } catch (error) {
      LivelinessDebugger.error('Session start error', error);
      throw error;
    }
  }
}
```

---

## Security Considerations

### 1. Credential Security
```typescript
// Never store credentials in localStorage or sessionStorage
// Credentials are automatically expired by AWS
class SecureCredentialManager {
  private credentials: LivelinessCredentials | null = null;
  private expirationTimer: NodeJS.Timeout | null = null;

  setCredentials(credentials: LivelinessCredentials): void {
    this.credentials = credentials;
    
    // Clear credentials before expiration
    const expirationTime = new Date(credentials.expiration).getTime() - Date.now() - 60000; // 1 minute buffer
    this.expirationTimer = setTimeout(() => {
      this.clearCredentials();
    }, expirationTime);
  }

  getCredentials(): LivelinessCredentials | null {
    return this.credentials;
  }

  clearCredentials(): void {
    this.credentials = null;
    if (this.expirationTimer) {
      clearTimeout(this.expirationTimer);
      this.expirationTimer = null;
    }
  }
}
```

### 2. HTTPS Enforcement
```typescript
// utils/securityUtils.ts
export class SecurityUtils {
  static enforceHTTPS(): void {
    if (location.protocol !== 'https:' && location.hostname !== 'localhost') {
      throw new Error('HTTPS is required for liveliness checks');
    }
  }

  static validateOrigin(): boolean {
    const allowedOrigins = [
      'https://yourdomain.com',
      'https://app.yourdomain.com',
      'http://localhost:3000', // Development only
    ];
    
    return allowedOrigins.includes(location.origin);
  }
}
```

### 3. Content Security Policy
```html
<!-- Add to your HTML head -->
<meta http-equiv="Content-Security-Policy" content="
  default-src 'self';
  script-src 'self' 'unsafe-inline' https://sdk.amazonaws.com;
  connect-src 'self' https://*.amazonaws.com;
  media-src 'self' blob:;
  img-src 'self' data: blob:;
">
```

---

## Troubleshooting

### Common Issues & Solutions

#### 1. Camera Access Denied
```typescript
// Check permissions and provide user guidance
async function checkCameraPermissions(): Promise<boolean> {
  try {
    const result = await navigator.permissions.query({ name: 'camera' as PermissionName });
    return result.state === 'granted';
  } catch {
    // Fallback: try to access camera
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stream.getTracks().forEach(track => track.stop());
      return true;
    } catch {
      return false;
    }
  }
}
```

#### 2. Network Issues
```typescript
// Implement network status monitoring
class NetworkMonitor {
  private isOnline: boolean = navigator.onLine;

  constructor() {
    window.addEventListener('online', () => {
      this.isOnline = true;
      console.log('Network connection restored');
    });

    window.addEventListener('offline', () => {
      this.isOnline = false;
      console.log('Network connection lost');
    });
  }

  isConnected(): boolean {
    return this.isOnline;
  }

  async waitForConnection(timeoutMs: number = 30000): Promise<boolean> {
    if (this.isOnline) return true;

    return new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(false), timeoutMs);
      
      const checkConnection = () => {
        if (this.isOnline) {
          clearTimeout(timeout);
          resolve(true);
        }
      };

      window.addEventListener('online', checkConnection, { once: true });
    });
  }
}
```

#### 3. AWS SDK Issues
```typescript
// Handle AWS SDK initialization errors
class AWSConnectionManager {
  static async testConnection(): Promise<boolean> {
    try {
      // Test with a simple AWS service call
      const client = new RekognitionClient({
        region: 'us-east-1',
        credentials: {
          accessKeyId: 'test',
          secretAccessKey: 'test',
          sessionToken: 'test',
        },
      });

      // This will fail but we can catch the specific error type
      await client.send(new GetFaceLivenessSessionResultsCommand({ 
        SessionId: 'test' 
      }));
      
      return true;
    } catch (error) {
      // Check if it's a credentials error vs network error
      if (error.name === 'CredentialsProviderError') {
        console.log('AWS credentials issue');
        return false;
      }
      
      if (error.name === 'NetworkError') {
        console.log('AWS network issue');
        return false;
      }
      
      // Other errors might be expected (like invalid session)
      return true;
    }
  }
}
```

### Performance Optimization

```typescript
// Optimize video stream for better performance
class OptimizedCameraManager extends CameraManager {
  async startCamera(videoElement: HTMLVideoElement): Promise<void> {
    try {
      // Use optimal settings for liveliness detection
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
          frameRate: { ideal: 30, max: 60 },
          facingMode: 'user',
          // Optimize for face detection
          aspectRatio: 16/9,
        },
        audio: false,
      });

      this.videoElement = videoElement;
      videoElement.srcObject = this.stream;
      
      // Optimize video element settings
      videoElement.playsInline = true;
      videoElement.muted = true;
      videoElement.autoplay = true;
      
      return new Promise((resolve, reject) => {
        videoElement.onloadedmetadata = () => {
          videoElement.play();
          resolve();
        };
        videoElement.onerror = reject;
      });
    } catch (error) {
      throw new Error(`Camera access failed: ${error.message}`);
    }
  }
}
```

---

## Complete Integration Example

Here's a complete working example that you can use as a starting point:

```typescript
// Complete integration example
import { LivelinessService } from './services/livelinessService';
import { CameraManager } from './utils/cameraUtils';
import { LivelinessErrorHandler } from './utils/errorHandler';
import { RetryManager } from './utils/retryUtils';

export class CompleteLivelinessIntegration {
  private service: LivelinessService;
  private cameraManager: CameraManager;
  private isActive: boolean = false;

  constructor() {
    this.service = new LivelinessService();
    this.cameraManager = new CameraManager();
  }

  async performCompleteLivelinessCheck(
    videoElement: HTMLVideoElement,
    onProgress?: (status: string, confidence?: number) => void,
    onComplete?: (result: any) => void,
    onError?: (error: Error) => void
  ): Promise<void> {
    try {
      this.isActive = true;

      // Step 1: Validate prerequisites
      await this.validatePrerequisites();

      // Step 2: Start camera with retry
      onProgress?.('Starting camera...');
      await RetryManager.withRetry(async () => {
        await this.cameraManager.startCamera(videoElement);
      }, 3, 1000);

      // Step 3: Start liveliness session with retry
      onProgress?.('Initializing liveliness session...');
      const sessionData = await RetryManager.withRetry(async () => {
        return await this.service.startSession();
      }, 3, 2000);

      // Step 4: Start AWS Face Liveness session
      onProgress?.('Starting face detection...');
      await this.service.startFaceLivenessSession();

      // Step 5: Poll for results with progress updates
      onProgress?.('Processing liveliness check...');
      const result = await this.service.pollResults(sessionData.kycSessionId, (progress) => {
        onProgress?.('Processing...', progress.liveness.confidence || undefined);
      }, 30, 2000);

      // Step 6: Handle completion
      onProgress?.('completed');
      onComplete?.(result);

    } catch (error) {
      const errorMessage = LivelinessErrorHandler.handleError(error);
      onProgress?.('error');
      onError?.(new Error(errorMessage));
    } finally {
      this.isActive = false;
      this.cameraManager.stopCamera();
    }
  }

  private async validatePrerequisites(): Promise<void> {
    // Check HTTPS
    if (location.protocol !== 'https:' && location.hostname !== 'localhost') {
      throw new Error('HTTPS is required for liveliness checks');
    }

    // Check camera availability
    const cameraAvailable = await CameraManager.isCameraAvailable();
    if (!cameraAvailable) {
      throw new Error('Camera not available on this device');
    }

    // Check network connection
    if (!navigator.onLine) {
      throw new Error('Network connection required');
    }
  }

  cancel(): void {
    this.isActive = false;
    this.cameraManager.stopCamera();
  }

  get active(): boolean {
    return this.isActive;
  }
}

// Usage example
const livelinessIntegration = new CompleteLivelinessIntegration();

// Start liveliness check (no applicationId needed)
livelinessIntegration.performCompleteLivelinessCheck(
  document.getElementById('video') as HTMLVideoElement,
  (status, confidence) => {
    console.log(`Status: ${status}${confidence ? `, Confidence: ${confidence}%` : ''}`);
  },
  (result) => {
    console.log('Liveliness check completed:', result);
    // Handle success
  },
  (error) => {
    console.error('Liveliness check failed:', error.message);
    // Handle error
  }
);
```

This comprehensive implementation guide provides everything needed to integrate AWS Face Liveness checks into your frontend application. The code is production-ready and includes proper error handling, security considerations, and performance optimizations.
