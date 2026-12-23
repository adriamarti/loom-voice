import '@floogic/ui/style.css';
import './index.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { OverlayView } from './views/OverlayView';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <OverlayView />
  </React.StrictMode>
);
