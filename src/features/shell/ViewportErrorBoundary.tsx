/**
 * Catches a failure of the 3D view (the engine could not be created: WebGL context
 * refused, GPU lost, missing design token) and shows a message with a retry button in
 * place of the view, instead of a blank page. Exposes `ViewportErrorBoundary`.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';

import { Button } from '../../components/ui';

import { Notice } from './Notice';

/** Props of {@link ViewportErrorBoundary}. */
export interface ViewportErrorBoundaryProps {
  /** The 3D view. */
  readonly children: ReactNode;
}

interface ViewportErrorBoundaryState {
  readonly failed: boolean;
  /** Incremented on retry, to mount a fresh view. */
  readonly attempt: number;
}

/**
 * Renders its children until one of them throws while rendering or in an effect, then a
 * message in French with a "Réessayer" button that mounts the view again.
 */
export class ViewportErrorBoundary extends Component<
  ViewportErrorBoundaryProps,
  ViewportErrorBoundaryState
> {
  override state: ViewportErrorBoundaryState = { failed: false, attempt: 0 };

  /**
   * Switches to the failure message after a child threw.
   *
   * @returns The state with the failure flag set.
   */
  static getDerivedStateFromError(): Partial<ViewportErrorBoundaryState> {
    return { failed: true };
  }

  /**
   * Logs the failure for diagnosis; the user sees the message instead.
   *
   * @param error - What the view threw.
   * @param info - React component stack of the failure.
   */
  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('The 3D viewport failed to start.', error, info.componentStack);
  }

  /**
   * Renders the view, or the failure message.
   *
   * @returns The children, or the message with its retry button.
   */
  override render(): ReactNode {
    if (!this.state.failed) {
      return (
        <ViewportAttempt key={this.state.attempt}>{this.props.children}</ViewportAttempt>
      );
    }
    return (
      <Notice
        tone="alert"
        actions={
          <Button
            label="Réessayer"
            variant="primary"
            onClick={() => {
              this.setState((state) => ({ failed: false, attempt: state.attempt + 1 }));
            }}
          />
        }
      >
        <p>
          La vue 3D n&apos;a pas pu démarrer. Fermez les onglets 3D inutilisés puis
          réessayez ; si le problème persiste, rechargez la page ou essayez une version
          récente de Chrome, Firefox ou Edge.
        </p>
      </Notice>
    );
  }
}

/** Keyed wrapper, so that a retry mounts the children from scratch. */
function ViewportAttempt({ children }: { readonly children: ReactNode }) {
  return children;
}
