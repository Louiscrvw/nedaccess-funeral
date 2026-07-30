import { useEffect, useRef, useState, useCallback, type ChangeEvent } from 'react';
import { Box, Dialog, DialogContent, DialogTitle, IconButton, Stack, Typography, Alert, type Theme } from '@mui/material';
import { Close, CameraAlt, FlipCameraAndroid, Upload } from '@mui/icons-material';

interface CameraCaptureProps {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
  title?: string;
  /** Short helper line shown under the title, e.g. "Fit the whole card in the frame". */
  hint?: string;
  facingMode?: 'user' | 'environment';
  /** Shape of the dashed framing guide overlaid on the live feed: a rounded rectangle for
   *  document shots, an oval for face shots. Omit to hide the guide entirely. */
  frameShape?: 'card' | 'oval';
  /** When true, hides the upload-from-gallery button and disables the file-picker fallback.
   *  Use for user-facing KYC capture to enforce live photos only. Agents leave this false. */
  disableFileUpload?: boolean;
}

export function CameraCapture({ open, onClose, onCapture, title = 'Capture Photo', hint, facingMode = 'environment', frameShape, disableFileUpload = false }: CameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currentFacingMode, setCurrentFacingMode] = useState<'user' | 'environment'>(facingMode);
  const [cameraReady, setCameraReady] = useState(false);

  // Start camera when dialog opens
  useEffect(() => {
    if (open) {
      startCamera();
    } else {
      stopCamera();
    }

    return () => {
      stopCamera();
    };
  }, [open, currentFacingMode]);

  const startCamera = async () => {
    setError(null);
    setCameraReady(false);

    try {
      // Check if we're on HTTPS or localhost FIRST (otherwise browsers hide mediaDevices)
      const isSecure = window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      if (!isSecure) {
        throw new Error('Camera access requires HTTPS. Please use HTTPS or upload a photo instead.');
      }

      // Helper for legacy getUserMedia fallbacks
      const requestUserMedia = (constraints: MediaStreamConstraints) => {
        const anyNav: any = navigator as any;
        if (navigator.mediaDevices?.getUserMedia) {
          return navigator.mediaDevices.getUserMedia(constraints);
        }
        const legacy = anyNav.getUserMedia || anyNav.webkitGetUserMedia || anyNav.mozGetUserMedia || anyNav.msGetUserMedia;
        if (legacy) {
          return new Promise<MediaStream>((resolve, reject) => legacy.call(navigator, constraints, resolve, reject));
        }
        const err: any = new Error('getUserMedia_not_supported');
        err.name = 'NotSupportedError';
        throw err;
      };

      // Stop existing stream
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }

      const mediaStream = await requestUserMedia({
        video: {
          facingMode: currentFacingMode,
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        }
      });

      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
        videoRef.current.onloadedmetadata = () => {
          setCameraReady(true);
        };
      }

      setStream(mediaStream);
    } catch (err: any) {
      console.error('Failed to access camera:', err);
      
      // Provide more specific error messages
      let errorMessage = 'Failed to access camera. ';
      
      if (err.name === 'NotAllowedError') {
        errorMessage += 'Camera permission was denied. Please allow camera access and try again.';
      } else if (err.name === 'NotFoundError') {
        errorMessage += 'No camera found. Please connect a camera or upload a photo instead.';
      } else if (err.name === 'NotSupportedError') {
        errorMessage += 'Camera access is not supported in this context. Please use HTTPS or a modern browser, or upload a photo instead.';
      } else if (err.name === 'NotReadableError') {
        errorMessage += 'Camera is already in use by another application.';
      } else {
        errorMessage += err.message || 'Please ensure camera permissions are granted and try again.';
      }
      
      setError(errorMessage);
    }
  };

  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
      setStream(null);
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  };

  const capturePhoto = () => {
    if (!videoRef.current || !canvasRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;

    // Set canvas size to match video
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    // Draw video frame to canvas
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    // Convert canvas to blob
    canvas.toBlob((blob) => {
      if (!blob) return;

      const file = new File([blob], `photo_${Date.now()}.jpg`, { type: 'image/jpeg' });
      onCapture(file);
      handleClose();
    }, 'image/jpeg', 0.9);
  };

  const handleFileSelect = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onCapture(file);
      handleClose();
    }
  };

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  const toggleCamera = () => {
    setCurrentFacingMode(prev => prev === 'user' ? 'environment' : 'user');
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={handleClose}
        fullScreen
        sx={{
          '& .MuiDialog-paper': {
            bgcolor: (t: Theme) => t.palette.surfaces.cameraModalBg
          }
        }}
      >
        <DialogTitle sx={{ bgcolor: (t: Theme) => t.palette.surfaces.cameraModalBg, color: 'white', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', py: 2 }}>
          <Box>
            <Typography sx={{ fontWeight: 800, fontSize: 16 }}>{title}</Typography>
            {hint && (
              <Typography sx={{ fontSize: 12.5, color: (t: Theme) => t.palette.surfaces.cameraModalHintText, mt: 0.5 }}>{hint}</Typography>
            )}
          </Box>
          <IconButton
            onClick={handleClose}
            sx={{
              bgcolor: (t: Theme) => t.palette.surfaces.cameraModalControlBg,
              color: 'white',
              width: 34,
              height: 34,
              '&:hover': { bgcolor: (t: Theme) => t.palette.surfaces.cameraModalControlHoverBg },
            }}
          >
            <Close fontSize="small" />
          </IconButton>
        </DialogTitle>

        <DialogContent sx={{ p: 0, bgcolor: (t: Theme) => t.palette.surfaces.cameraModalBg, display: 'flex', flexDirection: 'column', position: 'relative' }}>
          {error && (
            <Box sx={{ position: 'absolute', top: 16, left: 16, right: 16, zIndex: 10 }}>
              <Alert severity="error" onClose={() => setError(null)}>
                {error}
              </Alert>
            </Box>
          )}

          {/* Video Preview or Upload Fallback */}
          <Box
            sx={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
              overflow: 'hidden'
            }}
          >
            {error ? (
              // Camera error fallback
              <Box
                sx={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  textAlign: 'center',
                  p: 4
                }}
              >
                {disableFileUpload ? (
                  // Users must use the live camera — no file upload allowed
                  <>
                    <Typography variant="h6" sx={{ mb: 2 }}>
                      Camera Not Available
                    </Typography>
                    <Typography variant="body2" sx={{ mb: 3, opacity: 0.8 }}>
                      Please allow camera access to continue. File uploads are not permitted for identity verification.
                    </Typography>
                    <IconButton
                      onClick={() => { setError(null); startCamera(); }}
                      sx={{ bgcolor: 'white', color: 'black', px: 3, py: 1, '&:hover': { bgcolor: 'rgba(255,255,255,0.9)' } }}
                    >
                      <CameraAlt sx={{ mr: 1 }} />
                      Retry Camera
                    </IconButton>
                  </>
                ) : (
                  // Agent / non-restricted mode — allow file upload fallback
                  <>
                    <Upload sx={{ fontSize: 80, mb: 2, opacity: 0.7 }} />
                    <Typography variant="h6" sx={{ mb: 2 }}>
                      Camera Not Available
                    </Typography>
                    <Typography variant="body2" sx={{ mb: 3, opacity: 0.8 }}>
                      Please upload a photo from your device instead
                    </Typography>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      capture="user"
                      style={{ display: 'none' }}
                      onChange={handleFileSelect}
                    />
                    <IconButton
                      onClick={() => fileInputRef.current?.click()}
                      sx={{ bgcolor: 'white', color: 'black', px: 3, py: 1, '&:hover': { bgcolor: 'rgba(255,255,255,0.9)' } }}
                    >
                      <Upload sx={{ mr: 1 }} />
                      Choose Photo
                    </IconButton>
                  </>
                )}
              </Box>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    transform: currentFacingMode === 'user' ? 'scaleX(-1)' : 'none'
                  }}
                />

                {!cameraReady && !error && (
                  <Box
                    sx={{
                      position: 'absolute',
                      top: '50%',
                      left: '50%',
                      transform: 'translate(-50%, -50%)',
                      color: 'white',
                      textAlign: 'center'
                    }}
                  >
                    <Typography>Starting camera...</Typography>
                  </Box>
                )}

                {/* Framing guide — rounded rectangle for documents, oval for face shots */}
                {cameraReady && frameShape && (
                  <Box
                    sx={{
                      position: 'absolute',
                      inset: frameShape === 'card' ? '20% 10%' : '10% 27%',
                      border: '2px dashed',
                      borderColor: (t: Theme) => t.palette.surfaces.cameraModalGuideColor,
                      borderRadius: frameShape === 'card' ? '12px' : '999px',
                      pointerEvents: 'none'
                    }}
                  />
                )}

                {/* Animated scanline overlay */}
                {cameraReady && (
                  <Box
                    sx={{
                      position: 'absolute',
                      left: '6%',
                      right: '6%',
                      height: '2px',
                      background: (t: Theme) => `linear-gradient(90deg, transparent, ${t.palette.surfaces.cameraModalAccent}, transparent)`,
                      pointerEvents: 'none',
                      '@keyframes camScanline': {
                        '0%': { top: '8%' },
                        '100%': { top: '88%' }
                      },
                      animation: 'camScanline 2s ease-in-out infinite alternate'
                    }}
                  />
                )}
              </>
            )}
          </Box>

          {/* Controls - only show when camera is working */}
          {!error && (
            <Stack
              direction="row"
              spacing={2}
              sx={{
                p: 3,
                bgcolor: (t: Theme) => t.palette.surfaces.cameraModalBg,
                justifyContent: 'center',
                alignItems: 'center'
              }}
            >
            {/* Upload from file — hidden for users (disableFileUpload), visible for agents */}
            {!disableFileUpload && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={handleFileSelect}
                />
                <IconButton
                  onClick={() => fileInputRef.current?.click()}
                  sx={{
                    bgcolor: 'rgba(255, 255, 255, 0.2)',
                    color: 'white',
                    '&:hover': {
                      bgcolor: 'rgba(255, 255, 255, 0.3)'
                    }
                  }}
                >
                  <Upload />
                </IconButton>
              </>
            )}

            {/* Capture button */}
            <IconButton
              onClick={capturePhoto}
              disabled={!cameraReady}
              sx={{
                width: 72,
                height: 72,
                bgcolor: 'success.main',
                border: '4px solid rgba(255, 255, 255, 0.25)',
                '&:hover': {
                  bgcolor: 'success.dark'
                },
                '&:disabled': {
                  bgcolor: (t: Theme) => t.palette.surfaces.cameraModalDisabledBg
                }
              }}
            >
              <CameraAlt sx={{ fontSize: 34, color: 'white' }} />
            </IconButton>

            {/* Flip camera */}
            <IconButton
              onClick={toggleCamera}
              disabled={!cameraReady}
              sx={{
                bgcolor: 'rgba(255, 255, 255, 0.2)',
                color: 'white',
                '&:hover': {
                  bgcolor: 'rgba(255, 255, 255, 0.3)'
                },
                '&:disabled': {
                  color: 'rgba(255, 255, 255, 0.3)'
                }
              }}
            >
              <FlipCameraAndroid />
            </IconButton>
            </Stack>
          )}

          {/* Hidden canvas for capture */}
          <canvas ref={canvasRef} style={{ display: 'none' }} />
        </DialogContent>
      </Dialog>
    </>
  );
}

