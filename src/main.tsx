/**
 * Browser entry point: mounts the React application into the `#root` element of
 * `index.html` and, in production builds, starts the offline support (service worker).
 * Holds no application logic; everything visible starts in `App`.
 */
// First, before any file that declares a Zod schema: see the header of the file.
import './lib/zod-configuration';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { startOfflineSupport } from './features/offline';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Cannot start Voxel Studio: index.html has no element with id "root".');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Production builds only: the development server serves modules that change at every
// edit, which a service worker must not cache.
if (import.meta.env.PROD) {
  void startOfflineSupport({ basePath: import.meta.env.BASE_URL });
}
