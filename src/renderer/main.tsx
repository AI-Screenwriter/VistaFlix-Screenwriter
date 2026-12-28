import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/literata';
import '@fontsource-variable/literata/wght-italic.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './shell';
import { listen, reloadSettings } from './store';

listen();
void reloadSettings();
createRoot(document.getElementById('root')!).render(<StrictMode><AppShell /></StrictMode>);
