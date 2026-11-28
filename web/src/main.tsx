import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import twinData from 'virtual:twin-data';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource/newsreader/400.css';
import '@fontsource/newsreader/400-italic.css';
import { App } from './App.tsx';
import './styles.css';

const rootElement = document.getElementById('root');
if (rootElement === null) throw new Error('Expected a #root element in index.html.');

createRoot(rootElement).render(
  <StrictMode>
    <App data={twinData} />
  </StrictMode>,
);
