import { Chip } from '@mui/material';

interface RoleBadgeProps {
  role: 'user' | 'agent' | 'ops' | 'admin';
}

export function RoleBadge({ role }: RoleBadgeProps) {
  const config = {
    user: { label: 'User', color: 'primary' as const },
    agent: { label: 'Agent', color: 'success' as const },
    ops: { label: 'Operations', color: 'secondary' as const },
    admin: { label: 'Admin', color: 'error' as const },
  };

  const { label, color } = config[role];
  
  return <Chip label={label} color={color} size="small" />;
}

