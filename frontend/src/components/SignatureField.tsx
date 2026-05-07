import { useRef, useState, useCallback, useEffect, type PointerEvent, type MouseEvent } from 'react';
import {
  Box,
  Button,
  Typography,
  Paper,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Alert
} from '@mui/material';
import {
  Edit as EditIcon,
  Clear as ClearIcon,
  Save as SaveIcon,
  Cancel as CancelIcon
} from '@mui/icons-material';

interface SignatureFieldProps {
  label: string;
  value?: string; // Base64 image data
  onChange: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
}

export default function SignatureField({ 
  label, 
  value, 
  onChange, 
  required = false, 
  disabled = false 
}: SignatureFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [signatureData, setSignatureData] = useState<string>(value || '');
  const [hasInk, setHasInk] = useState(false);

  // Sync local display state when the value prop changes (e.g. navigating between
  // sections that share the same field key, which would otherwise reuse this instance)
  useEffect(() => {
    setSignatureData(value || '');
  }, [value]);

  const updateInkStateFromCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      setHasInk(false);
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setHasInk(false);
      return;
    }
    try {
      const { width, height } = canvas;
      if (width === 0 || height === 0) {
        setHasInk(false);
        return;
      }
      const data = ctx.getImageData(0, 0, width, height).data;
      let found = false;
      for (let i = 0; i < data.length; i += 4 * 8) {
        if (data[i + 3] !== 0) {
          found = true;
          break;
        }
      }
      setHasInk(found);
    } catch {}
  }, []);

  const startDrawing = useCallback((e: PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Prevent scrolling/gestures on touch
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    e.preventDefault();
    setIsDrawing(true);

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.beginPath();
    ctx.moveTo(x, y);
    setHasInk(true);
  }, [disabled]);

  // Mouse fallback (older browsers)
  const startDrawingMouse = useCallback((e: MouseEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    e.preventDefault();
    setIsDrawing(true);

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.beginPath();
    ctx.moveTo(x, y);
    setHasInk(true);
  }, [disabled]);

  const draw = useCallback((e: PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing || disabled) return;
    
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.lineTo(x, y);
    ctx.stroke();
    setHasInk(true);
    updateInkStateFromCanvas();
  }, [isDrawing, disabled, updateInkStateFromCanvas]);

  const drawMouse = useCallback((e: MouseEvent<HTMLCanvasElement>) => {
    if (!isDrawing || disabled) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.lineTo(x, y);
    ctx.stroke();
    setHasInk(true);
    updateInkStateFromCanvas();
  }, [isDrawing, disabled, updateInkStateFromCanvas]);

  const stopDrawing = useCallback((e?: PointerEvent<HTMLCanvasElement>) => {
    setIsDrawing(false);
    if (e) {
      (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
    }
    updateInkStateFromCanvas();
  }, [updateInkStateFromCanvas]);

  const stopDrawingMouse = useCallback(() => {
    setIsDrawing(false);
    updateInkStateFromCanvas();
  }, [updateInkStateFromCanvas]);

  const clearSignature = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setSignatureData('');
    setHasInk(false);
  }, []);

  const saveSignature = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dataURL = canvas.toDataURL('image/png');
    setSignatureData(dataURL);
    onChange(dataURL);
    setDialogOpen(false);
  }, [onChange]);

  const openSignatureDialog = useCallback(() => {
    if (disabled) return;
    setDialogOpen(true);
    
    // Initialize canvas
    setTimeout(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Set canvas size
      canvas.width = 600;
      canvas.height = 200;

      // Set drawing properties
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Clear canvas
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // If there's existing signature data, draw it
      if (signatureData) {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setHasInk(true);
          updateInkStateFromCanvas();
        };
        img.src = signatureData;
      } else {
        setHasInk(false);
        updateInkStateFromCanvas();
      }
    }, 100);
  }, [disabled, signatureData, updateInkStateFromCanvas]);

  const closeDialog = useCallback(() => {
    setDialogOpen(false);
  }, []);

  return (
    <Box>
      <Typography variant="body2" sx={{ mb: 1, fontWeight: required ? 600 : 400 }}>
        {label} {required && <span style={{ color: 'red' }}>*</span>}
      </Typography>
      
      <Paper
        variant="outlined"
        sx={{
          p: 2,
          minHeight: 120,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: disabled ? 'default' : 'pointer',
          backgroundColor: disabled ? 'action.disabledBackground' : 'background.paper',
          '&:hover': disabled ? {} : {
            backgroundColor: 'action.hover'
          }
        }}
        onClick={openSignatureDialog}
      >
        {signatureData ? (
          <Box sx={{ textAlign: 'center' }}>
            <img
              src={signatureData}
              alt="Signature"
              style={{
                maxWidth: '100%',
                maxHeight: 100,
                border: '1px solid #ddd',
                borderRadius: 4
              }}
            />
            <Typography variant="caption" sx={{ mt: 1, display: 'block' }}>
              Click to edit signature
            </Typography>
          </Box>
        ) : (
          <Box sx={{ textAlign: 'center' }}>
            <EditIcon sx={{ fontSize: 48, color: 'text.secondary', mb: 1 }} />
            <Typography variant="body2" color="text.secondary">
              Click to add signature
            </Typography>
          </Box>
        )}
      </Paper>

      <Dialog
        open={dialogOpen}
        onClose={closeDialog}
        maxWidth="md"
        fullWidth
        PaperProps={{
          sx: { minHeight: 400 }
        }}
      >
        <DialogTitle>
          <Typography variant="h6">
            {label}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Please sign in the box below using your mouse or touch device
          </Typography>
        </DialogTitle>
        
        <DialogContent>
          <Box sx={{ textAlign: 'center', mb: 2 }}>
            <Alert severity="info" sx={{ mb: 2 }}>
              Draw your signature in the box below. You can clear and redraw as needed.
            </Alert>
            
            <Paper
              variant="outlined"
              sx={{
                display: 'inline-block',
                p: 1,
                backgroundColor: '#fafafa'
              }}
            >
              <canvas
                ref={canvasRef}
                style={{
                  border: '2px solid #ccc',
                  borderRadius: 4,
                  cursor: 'crosshair',
                  backgroundColor: 'white',
                  touchAction: 'none'
                }}
                onPointerDown={startDrawing}
                onPointerMove={draw}
                onPointerUp={stopDrawing}
                onPointerLeave={stopDrawing}
                onMouseDown={startDrawingMouse}
                onMouseMove={drawMouse}
                onMouseUp={stopDrawingMouse}
                onMouseLeave={stopDrawingMouse}
                onTouchStart={(e) => { e.preventDefault(); setHasInk(true); }}
                onTouchMove={(e) => { e.preventDefault(); setHasInk(true); }}
                onTouchEnd={(e) => { e.preventDefault(); setIsDrawing(false); }}
              />
            </Paper>
          </Box>
        </DialogContent>
        
        <DialogActions>
          <Button
            startIcon={<ClearIcon />}
            onClick={clearSignature}
            color="warning"
          >
            Clear
          </Button>
          <Button
            startIcon={<CancelIcon />}
            onClick={closeDialog}
          >
            Cancel
          </Button>
          <Button
            startIcon={<SaveIcon />}
            onClick={saveSignature}
            variant="contained"
            disabled={!(signatureData || hasInk)}
          >
            Save Signature
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
