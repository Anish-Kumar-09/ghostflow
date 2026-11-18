import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import twinData from 'virtual:twin-data';
import { App } from './App.tsx';

const rootElement = document.getElementById('root');
if (rootElement === null) throw new Error('Expected a #root element in index.html.');

createRoot(rootElement).render(
  <StrictMode>
    <App data={twinData} />
  </StrictMode>,
);
