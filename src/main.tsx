/**
 * Browser entry point: mounts the React application into the `#root` element of
 * `index.html`. Holds no application logic; everything visible starts in `App`.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Cannot start Voxel Studio: index.html has no element with id "root".');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
