import { ErrorBoundary } from './ui/ErrorBoundary';
import { GamePage } from './ui/GamePage';

export default function App() {
  return (
    <ErrorBoundary>
      <GamePage />
    </ErrorBoundary>
  );
}
