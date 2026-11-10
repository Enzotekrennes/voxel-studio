/**
 * Centered message that takes the place of the editor or of the 3D view when it cannot
 * be used: window too narrow, no WebGL 2, 3D engine failed to start. Exposes `Notice`.
 */
import type { ReactNode } from 'react';

import { Icon } from '../../components/ui';

/** Props of {@link Notice}. */
export interface NoticeProps {
  /** The message, in French; running text of 16px. */
  readonly children: ReactNode;
  /** `alert` for a failure the user did not cause (announced at once); `info` otherwise. */
  readonly tone: 'alert' | 'info';
  /** Buttons offered under the message, such as "Réessayer". */
  readonly actions?: ReactNode;
}

/**
 * Renders a centered message with the product name above it. It fills its parent; place
 * it in `<main>` for a full-screen message, or in the viewport area.
 *
 * @param props - See {@link NoticeProps}.
 * @returns The message block.
 */
export function Notice({ children, tone, actions }: NoticeProps) {
  return (
    <div className="notice" role={tone === 'alert' ? 'alert' : undefined}>
      <div className="notice__content">
        {tone === 'alert' ? (
          <span className="notice__icon">
            <Icon name="warning" />
          </span>
        ) : null}
        <div className="notice__message">{children}</div>
        {actions === undefined ? null : <div className="notice__actions">{actions}</div>}
      </div>
    </div>
  );
}
