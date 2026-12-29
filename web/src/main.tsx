import '@fontsource-variable/figtree/index.css';
import '@fontsource-variable/bricolage-grotesque/index.css';
import './estilos.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App.tsx';
import { clienteQuery, ProveedorUi } from './lib/contexto.tsx';

createRoot(document.getElementById('raiz')!).render(<StrictMode><QueryClientProvider client={clienteQuery}><BrowserRouter><ProveedorUi><App /></ProveedorUi></BrowserRouter></QueryClientProvider></StrictMode>);
