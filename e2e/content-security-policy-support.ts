/**
 * Helper shared by the end-to-end tests that check the Content Security Policy of the
 * production build: recording what the browser refuses under the policy. Not a test
 * file.
 */
import type { Page } from '@playwright/test';

/**
 * Start of the console line by which the page hands a `securitypolicyviolation` event to
 * the test; the rest of the line is the event, in JSON.
 */
const VIOLATION_REPORT_PREFIX = 'securitypolicyviolation ';

/** How browsers name the policy in the console lines they write about a refusal. */
const POLICY_CONSOLE_PATTERN = /Content[ -]Security[ -]Policy/i;

/** A refusal reported by the browser through a `securitypolicyviolation` event. */
export interface PolicyViolation {
  /** Directive that refused, for instance `script-src-elem`. */
  readonly directive: string;
  /** What was refused: an address, or `inline` or `eval` for code. */
  readonly blocked: string;
  /** Address of the document in which it happened. */
  readonly document: string;
}

/** What the browser refused in a page since {@link watchPolicyViolations} was called. */
export interface PolicyViolations {
  /** The `securitypolicyviolation` events of the page, oldest first. */
  readonly events: readonly PolicyViolation[];
  /** The console lines of the page that mention the policy, oldest first. */
  readonly consoleLines: readonly string[];
}

/**
 * Records every refusal of the Content Security Policy in a page, from the first byte of
 * each document it loads: the `securitypolicyviolation` events, and the console lines
 * that mention the policy.
 *
 * @param page - Page of the test; call before the navigation to watch.
 * @returns The refusals. Both arrays fill up as the browser reports them: read them
 *   after an exchange with the page (an assertion on its content, an evaluation), so
 *   that the reports sent before it have arrived.
 * @remarks Adds an init script to the page, which survives navigations and reloads.
 */
export async function watchPolicyViolations(page: Page): Promise<PolicyViolations> {
  const events: PolicyViolation[] = [];
  const consoleLines: string[] = [];
  page.on('console', (line) => {
    const text = line.text();
    if (text.startsWith(VIOLATION_REPORT_PREFIX)) {
      // Written by the init script below, which only sends this shape.
      events.push(
        JSON.parse(text.slice(VIOLATION_REPORT_PREFIX.length)) as PolicyViolation,
      );
    } else if (POLICY_CONSOLE_PATTERN.test(text)) {
      consoleLines.push(text);
    }
  });
  await page.addInitScript((prefix) => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const violation = {
        directive: event.effectiveDirective,
        blocked: event.blockedURI,
        document: event.documentURI,
      };
      console.error(`${prefix}${JSON.stringify(violation)}`);
    });
  }, VIOLATION_REPORT_PREFIX);
  return { events, consoleLines };
}
