import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { applyDocumentLanguage, applyDocumentTheme, getLanguage, getTheme } from './lib/appPreferences';
import { initPerformanceMode } from './lib/performanceMode';
import { I18nProvider } from './lib/i18n';
import './index.css';

applyDocumentTheme(getTheme());
applyDocumentLanguage(getLanguage());
initPerformanceMode();

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary fallbackTitle="FLICK CHAT hit an unexpected error">
    <I18nProvider>
      <App />
    </I18nProvider>
  </AppErrorBoundary>
);
