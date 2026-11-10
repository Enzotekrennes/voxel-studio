/**
 * Root component of the editor. For now it renders a minimal placeholder page that
 * proves the toolchain end to end; the editor shell replaces its content later.
 * Importing the design tokens here makes them available to every component.
 */
import './styles/tokens.css';

/**
 * Renders the application root: the product name and a one-line description.
 *
 * @returns The placeholder page shown until the editor shell exists.
 */
export function App() {
  return (
    <main>
      <h1>Voxel Studio</h1>
      <p>Éditeur de voxels : construisez votre maquette étape par étape.</p>
    </main>
  );
}
