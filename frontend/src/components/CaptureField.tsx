import { useEffect, useRef, useState, type ChangeEventHandler } from 'react';
import { Box, Button, Stack, Typography, LinearProgress, Paper, FormControl, InputLabel, Select, MenuItem } from '@mui/material';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import CameraAltIcon from '@mui/icons-material/CameraAlt';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import VideocamIcon from '@mui/icons-material/Videocam';
import ScreenshotMonitorIcon from '@mui/icons-material/ScreenshotMonitor';

type Props = {
  title: string;
  hint?: string;
  captureFacing?: 'user' | 'environment';
  accept?: string;
  busy?: boolean;
  onFileSelected: (file: File) => Promise<void> | void;
};

export default function CaptureField({ title, hint, captureFacing = 'environment', accept = 'image/*', busy, onFileSelected }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState<boolean>(false);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');

  const openPicker = () => inputRef.current?.click();

  const onChange: ChangeEventHandler<HTMLInputElement> = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    await onFileSelected(file);
  };

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const waitForVideoReady = (video: HTMLVideoElement) =>
    new Promise<void>((resolve) => {
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        resolve();
        return;
      }
      const onReady = () => {
        if (video.videoWidth && video.videoHeight) {
          cleanup();
          resolve();
        }
      };
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', onReady);
        video.removeEventListener('canplay', onReady);
      };
      video.addEventListener('loadedmetadata', onReady);
      video.addEventListener('canplay', onReady);
    });

  const startCamera = async () => {
    try {
      // stop any existing stream first
      stopStream();
      // Enumerate devices on first open
      if (videoDevices.length === 0) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const vids = devices.filter((d) => d.kind === 'videoinput');
        setVideoDevices(vids);
        if (vids.length && !selectedDeviceId) {
          setSelectedDeviceId(vids[0].deviceId);
        }
      }

      const constraints: MediaStreamConstraints = {
        video: selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId } }
          : { facingMode: captureFacing },
        audio: false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        try {
          await videoRef.current.play();
        } catch {}
        await waitForVideoReady(videoRef.current);
      }
      setIsCameraOpen(true);
    } catch (err) {
      console.error('Unable to open camera', err);
      setIsCameraOpen(false);
    }
  };

  const captureFromCamera = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    try {
      // Prefer ImageCapture API when available for better quality
      const track = streamRef.current?.getVideoTracks()[0];
      // @ts-ignore ImageCapture may not be typed in TS lib
      const ImageCaptureCtor = (window as any).ImageCapture;
      if (track && ImageCaptureCtor) {
        const imageCapture = new ImageCaptureCtor(track);
        const blob: Blob = await imageCapture.takePhoto();
        const file = new File([blob], 'capture.jpg', { type: blob.type || 'image/jpeg' });
        const url = URL.createObjectURL(file);
        setPreviewUrl(url);
        await onFileSelected(file);
        stopStream();
        setIsCameraOpen(false);
        return;
      }
    } catch (e) {
      // Fall back to canvas capture below
    }

    // Canvas fallback
    // Ensure video dimensions are ready; fallback to 1280x720
    const vWidth = video.videoWidth || 1280;
    const vHeight = video.videoHeight || 720;
    canvas.width = vWidth;
    canvas.height = vHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    let blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) {
      // final fallback via dataURL
      const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
      const byteString = atob(dataUrl.split(',')[1]);
      const mimeString = dataUrl.split(',')[0].split(':')[1].split(';')[0];
      const ab = new ArrayBuffer(byteString.length);
      const ia = new Uint8Array(ab);
      for (let i = 0; i < byteString.length; i++) ia[i] = byteString.charCodeAt(i);
      blob = new Blob([ab], { type: mimeString });
    }
    const file = new File([blob], 'capture.jpg', { type: 'image/jpeg' });
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    await onFileSelected(file);
    stopStream();
    setIsCameraOpen(false);
  };

  useEffect(() => {
    return () => {
      stopStream();
    };
  }, []);

  return (
    <Stack spacing={1}>
      <Typography variant="subtitle2">{title}</Typography>
      <Paper variant="outlined" sx={{ p: 1, borderStyle: 'dashed' }}>
        <Box sx={{ 
          position: 'relative', 
          borderRadius: 1, 
          overflow: 'hidden', 
          aspectRatio: '4 / 3', 
          bgcolor: 'background.default', 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center',
          maxHeight: { xs: '200px', sm: '300px' },
          width: '100%'
        }}>
          {isCameraOpen ? (
            <video ref={videoRef} autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : previewUrl ? (
            <img src={previewUrl} alt={title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <Stack spacing={1} alignItems="center">
              <PhotoCameraIcon color="primary" sx={{ fontSize: 40 }} />
              {hint && <Typography variant="body2" color="text.secondary" sx={{ px: 1, textAlign: 'center' }}>{hint}</Typography>}
            </Stack>
          )}
          {busy && <LinearProgress sx={{ position: 'absolute', left: 0, right: 0, bottom: 0 }} />}
        </Box>

        {isCameraOpen && (
          <Stack spacing={1} sx={{ mt: 1 }}>
            <FormControl size="small" fullWidth>
              <InputLabel id="camera-select-label">Camera</InputLabel>
              <Select
                labelId="camera-select-label"
                label="Camera"
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(String(e.target.value))}
              >
                {videoDevices.map((d) => (
                  <MenuItem key={d.deviceId} value={d.deviceId}>{d.label || 'Camera'}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <Button fullWidth variant="outlined" onClick={startCamera} startIcon={<VideocamIcon />}>Switch / Refresh</Button>
              <Button fullWidth variant="contained" onClick={captureFromCamera} startIcon={<ScreenshotMonitorIcon />}>Capture</Button>
              <Button fullWidth variant="outlined" color="inherit" onClick={() => { stopStream(); setIsCameraOpen(false); }}>Close</Button>
            </Stack>
          </Stack>
        )}

        {!isCameraOpen && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 1 }}>
            <Button 
              fullWidth 
              variant="outlined" 
              startIcon={<CameraAltIcon />} 
              onClick={startCamera}
              sx={{ minHeight: 48 }}
            >
              Use camera
            </Button>
            <Button 
              fullWidth 
              variant="contained" 
              startIcon={<UploadFileIcon />} 
              onClick={openPicker}
              sx={{ minHeight: 48 }}
            >
              {previewUrl ? 'Choose again' : 'Choose file'}
            </Button>
          </Stack>
        )}

        <input ref={inputRef} type="file" accept={accept} capture={captureFacing} onChange={onChange} hidden />
        <canvas ref={canvasRef} style={{ display: 'none' }} />
      </Paper>
    </Stack>
  );
}


