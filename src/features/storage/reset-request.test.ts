/**
 * Unit tests of the reset request read from the address of the page: which addresses
 * ask for a reset, and how the parameter is removed once the request is honored.
 */
import { afterEach, expect, test, vi } from 'vitest';

import { clearResetRequest, isResetRequested } from './reset-request';

/** Changes the address of the test page without loading anything. */
function visit(address: string): void {
  window.history.replaceState(null, '', address);
}

afterEach(() => {
  vi.restoreAllMocks();
  visit('/');
});

test.each([
  ['/?reset', true],
  ['/?reset=1', true],
  ['/?reset=', true],
  ['/?ref=portfolio&reset', true],
  ['/', false],
  ['/?ref=portfolio', false],
  ['/?resets=1', false],
  ['/?RESET', false],
  ['/#reset', false],
])('the address "%s" asks for a reset: %s', (address, requested) => {
  visit(address);

  expect(isResetRequested()).toBe(requested);
});

test('clearing removes the parameter and keeps the path, the other parameters and the fragment', () => {
  visit('/voxel-studio/?a=1&reset=oui&b=2#aide');

  clearResetRequest();

  expect(isResetRequested()).toBe(false);
  expect(window.location.pathname).toBe('/voxel-studio/');
  expect(window.location.search).toBe('?a=1&b=2');
  expect(window.location.hash).toBe('#aide');
});

test('clearing keeps the state of the history entry and adds no entry', () => {
  window.history.replaceState({ from: 'test' }, '', '/?reset');
  const entries = window.history.length;

  clearResetRequest();

  expect(window.history.state).toEqual({ from: 'test' });
  expect(window.history.length).toBe(entries);
});

test('clearing leaves an address without the parameter untouched', () => {
  visit('/?a=b c');
  const replaceState = vi.spyOn(window.history, 'replaceState');

  clearResetRequest();

  expect(replaceState).not.toHaveBeenCalled();
});

test('a browser that refuses to rewrite the address is logged, not fatal', () => {
  visit('/?reset');
  const refusal = new DOMException('The operation is insecure.', 'SecurityError');
  vi.spyOn(window.history, 'replaceState').mockImplementation(() => {
    throw refusal;
  });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  expect(() => {
    clearResetRequest();
  }).not.toThrow();
  expect(warn).toHaveBeenCalledWith(expect.any(String), refusal);
});
