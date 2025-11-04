import { Box, Typography } from '@mui/material';
import type { ReactNode } from 'react';

export interface StepLayoutProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  children: ReactNode;
}

export default function StepLayout({ title, subtitle, icon, children }: StepLayoutProps) {
  return (
    <Box sx={{ p: 4 }}>
      <Box>
        <Box sx={{ textAlign: 'center', mb: 4 }}>
          {icon}
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>{title}</Typography>
          {subtitle && (
            <Typography variant="body2" color="text.secondary">{subtitle}</Typography>
          )}
        </Box>
        {children}
      </Box>
    </Box>
  );
}


