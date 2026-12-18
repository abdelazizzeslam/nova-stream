import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './index.css';

const bootWin = window as Window & {
  __CINEVA_APP_MOUNTED__?: boolean;
  __vite_is_modern_browser?: boolean;
};

if (!bootWin.__CINEVA_APP_MOUNTED__) {
  bootWin.__CINEVA_APP_MOUNTED__ = true;
  bootWin.__vite_is_modern_browser = true;
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
