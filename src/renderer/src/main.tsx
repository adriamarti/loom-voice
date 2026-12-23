import '@floogic/ui/style.css';
import './index.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { applyLoomVoiceTheme } from './theme/loomVoiceTheme';
import { DashboardView } from './views/DashboardView';

applyLoomVoiceTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <DashboardView />
  </React.StrictMode>
);
