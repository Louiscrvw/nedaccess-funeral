import { useRef, useCallback, useState, useEffect, type MouseEvent, type TouchEvent } from 'react';
import { 
  Box, 
  Typography, 
  Paper, 
  Stack, 
  IconButton,
  Tooltip,
  Alert
} from '@mui/material';
import { 
  Clear as ClearIcon, 
  Download as DownloadIcon,
  CheckCircle as CheckCircleIcon 
} from '@mui/icons-material';

interface SignaturePadProps {
  value?: string; // Base64 signature data
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: boolean;
  helperText?: string;
  required?: boolean;
  label?: string;
  width?: number;
  height?: number;
  disabled?: boolean;
}

// Simple canvas-based signature pad implementation
export default function SignaturePad({
  value,
  onChange,
  onBlur,
  error = false,
  helperText,
  required = false,
  label,
  width = 400,
  height = 200,
  disabled = false
}: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasSignature, setHasSignature] = useState(!!value);
  const [lastPoint, setLastPoint] = useState<{ x: number; y: number } | null>(null);

  // Initialize canvas
  const initializeCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Set canvas size
    canvas.width = width;
    canvas.height = height;

    // Set drawing styles
    ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--mui-palette-text-primary') || '#003a29';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Load existing signature if provided
    if (value) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0);
        setHasSignature(true);
      };
      img.src = value;
    }
  }, [width, height, value]);

  // Initialize canvas on mount
  useEffect(() => {
    initializeCanvas();
  }, [initializeCanvas]);

  // Start drawing
  const startDrawing = useCallback((e: MouseEvent<HTMLCanvasElement> | TouchEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    
    setIsDrawing(true);
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    let clientX: number, clientY: number;
    
    if ('touches' in e) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }

    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;

    setLastPoint({ x, y });
  }, [disabled]);

  // Draw line
  const draw = useCallback((e: MouseEvent<HTMLCanvasElement> | TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing || disabled || !lastPoint) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    let clientX: number, clientY: number;
    
    if ('touches' in e) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }

    const currentX = (clientX - rect.left) * scaleX;
    const currentY = (clientY - rect.top) * scaleY;

    ctx.beginPath();
    ctx.moveTo(lastPoint.x, lastPoint.y);
    ctx.lineTo(currentX, currentY);
    ctx.stroke();

    setLastPoint({ x: currentX, y: currentY });
    setHasSignature(true);
  }, [isDrawing, disabled, lastPoint]);

  // Stop drawing
  const stopDrawing = useCallback(() => {
    if (!isDrawing) return;
    
    setIsDrawing(false);
    setLastPoint(null);
    
    // Convert canvas to base64 and call onChange
    const canvas = canvasRef.current;
    if (canvas) {
      const dataURL = canvas.toDataURL('image/png');
      onChange(dataURL);
    }
    
    onBlur?.();
  }, [isDrawing, onChange, onBlur]);

  // Clear signature
  const clearSignature = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasSignature(false);
    onChange('');
    onBlur?.();
  }, [onChange, onBlur]);

  // Download signature
  const downloadSignature = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !hasSignature) return;

    const link = document.createElement('a');
    link.download = `signature-${new Date().toISOString().split('T')[0]}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  }, [hasSignature]);

  return (
    <Box>
      {label && (
        <Typography 
          variant="body2" 
          sx={{ 
            mb: 1, 
            fontWeight: 500,
            color: error ? 'error.main' : 'text.primary'
          }}
        >
          {label}
          {required && <span style={{ color: 'red' }}> *</span>}
        </Typography>
      )}
      
      <Paper
        elevation={1}
        sx={{
          border: error ? '2px solid' : '1px solid',
          borderColor: error ? 'error.main' : 'divider',
          borderRadius: 2,
          overflow: 'hidden',
          position: 'relative',
          backgroundColor: disabled ? 'action.disabledBackground' : 'background.paper'
        }}
      >
        <canvas
          ref={canvasRef}
          onMouseDown={startDrawing}
          onMouseMove={draw}
          onMouseUp={stopDrawing}
          onMouseLeave={stopDrawing}
          onTouchStart={startDrawing}
          onTouchMove={draw}
          onTouchEnd={stopDrawing}
          style={{
            display: 'block',
            cursor: disabled ? 'not-allowed' : 'crosshair',
            width: '100%',
            height: `${height}px`,
            backgroundColor: 'var(--mui-palette-background-paper)'
          }}
        />
        
        {/* Overlay for disabled state */}
        {disabled && (
          <Box
            sx={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: 'rgba(0,0,0,0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <Typography variant="body2" color="text.disabled">
              Signature pad disabled
            </Typography>
          </Box>
        )}
      </Paper>

      {/* Action buttons */}
      <Stack 
        direction="row" 
        spacing={1} 
        sx={{ mt: 1, justifyContent: 'space-between', alignItems: 'center' }}
      >
        <Stack direction="row" spacing={1}>
          <Tooltip title="Clear signature">
            <IconButton
              size="small"
              onClick={clearSignature}
              disabled={disabled || !hasSignature}
              color="error"
            >
              <ClearIcon />
            </IconButton>
          </Tooltip>
          
          <Tooltip title="Download signature">
            <IconButton
              size="small"
              onClick={downloadSignature}
              disabled={disabled || !hasSignature}
              color="primary"
            >
              <DownloadIcon />
            </IconButton>
          </Tooltip>
        </Stack>

        {hasSignature && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <CheckCircleIcon color="success" sx={{ fontSize: 16 }} />
            <Typography variant="caption" color="success.main">
              Signature captured
            </Typography>
          </Box>
        )}
      </Stack>

      {/* Helper text or error message */}
      {helperText && (
        <Typography 
          variant="caption" 
          color={error ? 'error.main' : 'text.secondary'}
          sx={{ mt: 0.5, display: 'block' }}
        >
          {helperText}
        </Typography>
      )}

      {/* Instructions */}
      {!hasSignature && !disabled && (
        <Alert severity="info" sx={{ mt: 1 }}>
          <Typography variant="caption">
            Use your mouse or touch to sign in the box above. 
            {required && ' This signature is required.'}
          </Typography>
        </Alert>
      )}
    </Box>
  );
}
