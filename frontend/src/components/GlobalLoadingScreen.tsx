import NedAccessLoadingScreen from './NedAccessLoadingScreen';
import { useLoading } from '../contexts/LoadingContext';

export default function GlobalLoadingScreen() {
  const { loadingState } = useLoading();

  return (
    <NedAccessLoadingScreen
      open={loadingState.isLoading}
      message={loadingState.message}
      variant={loadingState.variant}
      size={loadingState.size}
      showBackdrop={loadingState.variant === 'fullscreen'}
    />
  );
}
