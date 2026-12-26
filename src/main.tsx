import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { applyDocumentLanguage, applyDocumentTheme, getLanguage, getTheme } from './lib/appPreferences';
import { I18nProvider } from './lib/i18n';
import './index.css';

applyDocumentTheme(getTheme());
applyDocumentLanguage(getLanguage());

createRoot(document.getElementById('root')!).render(
  <I18nProvider>
    <App />
  </I18nProvider>
);
