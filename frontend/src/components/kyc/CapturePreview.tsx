import { useEffect, useRef, useState, type ChangeEventHandler } from 'react';
import { 
  Box, 
  Button, 
  Stack, 
  LinearProgress, 
  Alert, 
  Card,
  CardContent,
  Typography,
  Fade
} from '@mui/material';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import VideocamIcon from '@mui/icons-material/Videocam';
import ScreenshotMonitorIcon from '@mui/icons-material/ScreenshotMonitor';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';

export default function CapturePreview({
  facing = 'environment',
  onValid,
  ariaLabel,
  initialFile,
}: {
  facing?: 'user' | 'environment';
  onValid: (file: File, capture?: { live: boolean; cameraFacing: 'user' | 'environment'; device: 'webcam' | 'mobile' | 'upload' }) => void;
  ariaLabel?: string;
  initialFile?: File | null;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [busy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [hasCamera, setHasCamera] = useState<boolean>(false);
  const [isCameraOpen, setIsCameraOpen] = useState<boolean>(false);

  useEffect(() => {
    navigator.mediaDevices?.enumerateDevices?.().then((ds) => {
      setHasCamera(ds.some((d) => d.kind === 'videoinput'));
    }).catch(() => setHasCamera(false));
  }, []);

  const stop = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setIsCameraOpen(false);
  };

  useEffect(() => () => stop(), []);
  useEffect(() => {
    if (isCameraOpen && videoRef.current && streamRef.current) {
      // attach stream after open flag to ensure element is mounted
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [isCameraOpen]);
  useEffect(() => {
    if (initialFile) {
      const url = URL.createObjectURL(initialFile);
      setIsCameraOpen(false);
      setPreviewUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return url; });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  const startCamera = async () => {
    setErr(null);
    try {
      stop();
      const constraints: MediaStreamConstraints = { 
        video: { 
          facingMode: { ideal: facing } as any,
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
          // Try higher resolutions if supported
          advanced: [{ width: 2560, height: 1440 }, { width: 1920, height: 1080 }]
        }, 
        audio: false 
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      // Attempt to enable continuous focus/exposure if supported
      try {
        const track = stream.getVideoTracks?.()[0];
        // @ts-ignore non-standard constraints may be supported
        await track?.applyConstraints?.({ advanced: [{ focusMode: 'continuous' }, { exposureMode: 'continuous' }] });
      } catch {}
      setIsCameraOpen(true);
    } catch (e) {
      setErr('Camera unavailable');
    }
  };

  const pickFile = () => inputRef.current?.click();

  const validateAndSet = async (file: File, captureMetadata?: { live: boolean; cameraFacing: 'user' | 'environment'; device: 'webcam' | 'mobile' | 'upload' }) => {
    setErr(null);
    if (!['image/jpeg', 'image/png'].includes(file.type)) { setErr('Please add a clear photo'); return; }
    if (file.size > 10 * 1024 * 1024) { setErr('File too large'); return; }
    // optional blur check via variance
    try {
      const img = await createImageBitmap(file);
      const canvas = canvasRef.current!;
      canvas.width = img.width; canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let sum = 0, sumSq = 0; const n = data.length / 4;
        for (let i = 0; i < data.length; i += 4) { const g = data[i]*0.3 + data[i+1]*0.59 + data[i+2]*0.11; sum += g; sumSq += g*g; }
        const mean = sum / n; const variance = sumSq / n - mean * mean;
        if (variance < 250) { setErr('Please add a clear photo'); return; }
      }
    } catch {}
    const url = URL.createObjectURL(file);
    // cleanup previous
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
    onValid(file, captureMetadata);
  };

  const onChange: ChangeEventHandler<HTMLInputElement> = async (e) => {
    const f = e.target.files?.[0];
    if (f) validateAndSet(f, {
      live: false,
      cameraFacing: facing,
      device: 'upload'
    });
  };

  const capture = async () => {
    const video = videoRef.current; const canvas = canvasRef.current;
    if (!video || !canvas) return;
    try {
      const track = streamRef.current?.getVideoTracks()[0];
      // @ts-ignore experimental
      const ImageCaptureCtor = (window as any).ImageCapture;
      if (track && ImageCaptureCtor) {
        const imageCapture = new ImageCaptureCtor(track);
        const blob: Blob = await imageCapture.takePhoto();
        const file = new File([blob], 'capture.jpg', { type: blob.type || 'image/jpeg' });
        await validateAndSet(file, {
          live: true,
          cameraFacing: facing,
          device: 'webcam'
        });
        stop();
        return;
      }
    } catch {}
    // fallback
    const track = streamRef.current?.getVideoTracks()[0];
    const settings = track?.getSettings ? track.getSettings() : undefined;
    const vWidth = (settings?.width as number | undefined) || video.videoWidth || 1920; 
    const vHeight = (settings?.height as number | undefined) || video.videoHeight || 1080;
    canvas.width = vWidth; canvas.height = vHeight;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    // Improve resampling quality
    // @ts-ignore
    ctx.imageSmoothingEnabled = true;
    // @ts-ignore
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(video, 0, 0, vWidth, vHeight);
    await new Promise<void>((resolve) => setTimeout(resolve));
    const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.98));
    if (!blob) { setErr('Please add a clear photo'); return; }
    const file = new File([blob], 'capture.jpg', { type: 'image/jpeg' });
    await validateAndSet(file, {
      live: true,
      cameraFacing: facing,
      device: 'webcam'
    });
    stop();
  };

  return (
    <Stack spacing={2}>
      {err && (
        <Fade in={!!err}>
          <Alert 
            severity="error" 
            role="alert"
            icon={<ErrorIcon />}
            sx={{ borderRadius: 2 }}
          >
            {err}
          </Alert>
        </Fade>
      )}
      
      <Card 
        variant="outlined" 
        sx={{ 
          overflow: 'hidden',
          border: previewUrl ? '2px solid' : '2px dashed',
          borderColor: previewUrl ? 'success.main' : 'divider',
          transition: 'all 0.3s ease-in-out',
          '&:hover': {
            borderColor: previewUrl ? 'success.main' : 'primary.main',
            boxShadow: 2
          }
        }}
      >
        <Box 
          sx={{ 
            position: 'relative', 
            borderRadius: 0, 
            overflow: 'hidden', 
            width: '100%', 
            pt: '75%', 
            bgcolor: 'background.default',
            minHeight: 200
          }} 
          aria-label={ariaLabel}
        >
          <Box sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {isCameraOpen ? (
              <video 
                ref={videoRef} 
                autoPlay 
                playsInline 
                muted 
                style={{ 
                  width: '100%', 
                  height: '100%', 
                  objectFit: 'cover',
                  borderRadius: 8
                }} 
              />
            ) : previewUrl ? (
              <Box sx={{ position: 'relative', width: '100%', height: '100%' }}>
                <img 
                  src={previewUrl} 
                  alt="Captured photo" 
                  style={{ 
                    width: '100%', 
                    height: '100%', 
                    objectFit: 'cover',
                    borderRadius: 8
                  }} 
                />
                <Box sx={{
                  position: 'absolute',
                  top: 12,
                  right: 12,
                  bgcolor: 'success.main',
                  color: 'white',
                  borderRadius: '50%',
                  width: 32,
                  height: 32,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}>
                  <CheckCircleIcon sx={{ fontSize: 20 }} />
                </Box>
              </Box>
            ) : (
              <Stack spacing={2} alignItems="center" sx={{ textAlign: 'center', p: 3 }}>
                <Box sx={{
                  width: 80,
                  height: 80,
                  borderRadius: '50%',
                  bgcolor: 'primary.main' + '20',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  mb: 1
                }}>
                  <PhotoCameraIcon color="primary" sx={{ fontSize: 40 }} />
                </Box>
                <Typography variant="body2" color="text.secondary">
                  {facing === 'user' ? 'Position your face in the frame' : 'Position your document in the frame'}
                </Typography>
              </Stack>
            )}
            {busy && (
              <LinearProgress 
                sx={{ 
                  position: 'absolute', 
                  left: 0, 
                  right: 0, 
                  bottom: 0,
                  height: 4,
                  '& .MuiLinearProgress-bar': {
                    background: (t) => t.palette.gradients.primary
                  }
                }} 
              />
            )}
          </Box>
        </Box>
        
        <CardContent sx={{ p: 2 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            {hasCamera && !isCameraOpen && (
              <Button 
                fullWidth 
                variant="outlined" 
                onClick={startCamera} 
                startIcon={<VideocamIcon />}
                sx={{ 
                  borderRadius: 2,
                  textTransform: 'none',
                  fontWeight: 600,
                  borderColor: 'primary.main',
                  color: 'primary.main',
                  '&:hover': {
                    borderColor: 'primary.dark',
                    backgroundColor: 'primary.main' + '08'
                  }
                }}
              >
                Use Camera
              </Button>
            )}
            {isCameraOpen && (
              <>
                <Button 
                  fullWidth 
                  variant="contained" 
                  onClick={capture} 
                  startIcon={<ScreenshotMonitorIcon />}
                  sx={{ 
                    borderRadius: 2,
                    textTransform: 'none',
                    fontWeight: 600,
                    background: (t) => t.palette.gradients.primary,
                    '&:hover': {
                      background: (t) => t.palette.gradients.primary,
                      transform: 'translateY(-1px)',
                      boxShadow: 4
                    }
                  }}
                >
                  Capture Photo
                </Button>
                <Button 
                  fullWidth 
                  variant="outlined" 
                  color="inherit" 
                  onClick={stop}
                  sx={{ 
                    borderRadius: 2,
                    textTransform: 'none',
                    fontWeight: 600
                  }}
                >
                  Close Camera
                </Button>
              </>
            )}
            <Button 
              fullWidth 
              variant={hasCamera ? 'outlined' : 'contained'} 
              onClick={pickFile} 
              startIcon={<UploadFileIcon />}
              sx={{ 
                borderRadius: 2,
                textTransform: 'none',
                fontWeight: 600,
                ...(hasCamera ? {
                  borderColor: 'secondary.main',
                  color: 'secondary.main',
                  '&:hover': {
                    borderColor: 'secondary.dark',
                    backgroundColor: 'secondary.main' + '08'
                  }
                } : {
                  background: (t) => t.palette.gradients.primary,
                  '&:hover': {
                    background: (t) => t.palette.gradients.primary,
                    transform: 'translateY(-1px)',
                    boxShadow: 4
                  }
                })
              }}
            >
              {hasCamera ? 'Choose File' : 'Capture or Upload'}
            </Button>
          </Stack>
        </CardContent>
      </Card>
      
      <input ref={inputRef} type="file" accept="image/*" capture={facing} onChange={onChange} hidden />
      <canvas ref={canvasRef} style={{ display: 'none' }} />
    </Stack>
  );
}


