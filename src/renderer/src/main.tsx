import '@floogic/ui/style.css';
import './index.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { DashboardView } from './views/DashboardView';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <DashboardView />
  </React.StrictMode>
);
