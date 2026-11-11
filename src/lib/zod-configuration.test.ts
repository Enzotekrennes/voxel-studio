/**
 * Unit tests of the Zod configuration of the application: once the file is imported,
 * creating and using an object schema never calls the `Function` constructor, which the
 * Content Security Policy of the published site forbids, and schemas validate as before.
 * A first test shows the call Zod makes by default, so that the second one cannot pass
 * by looking in the wrong place.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

/**
 * Replaces the global `Function` by a stand-in that behaves the same and counts how many
 * times code is built from text with it, called with or without `new`.
 *
 * @returns The counter; `calls` is read after the code under test has run.
 * @remarks Changes a global until `vi.unstubAllGlobals()` is called.
 */
function countFunctionConstructorCalls(): { readonly calls: number } {
  const counter = { calls: 0 };
  vi.stubGlobal(
    'Function',
    new Proxy(Function, {
      construct(target, parameters) {
        counter.calls += 1;
        return Reflect.construct(target, parameters) as object;
      },
      apply(target, thisArgument, parameters) {
        counter.calls += 1;
        return Reflect.apply(target, thisArgument, parameters) as unknown;
      },
    }),
  );
  return counter;
}

describe('Zod configuration', () => {
  beforeEach(() => {
    // Zod keeps its configuration on the global object and remembers the answer of its
    // check: both are reset so that each test loads a Zod that has decided nothing yet.
    vi.resetModules();
    Reflect.deleteProperty(globalThis, '__zod_globalConfig');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('by default, creating an object schema calls the Function constructor', async () => {
    const counter = countFunctionConstructorCalls();
    const { z } = await import('zod');

    z.object({ size: z.number() });

    expect(counter.calls).toBeGreaterThan(0);
  });

  test('once the configuration is imported, no schema calls the Function constructor', async () => {
    const counter = countFunctionConstructorCalls();
    await import('./zod-configuration');
    const { z } = await import('zod');

    const schema = z.object({ size: z.number().int(), name: z.string().optional() });
    const accepted = schema.safeParse({ size: 32, name: 'Maquette', extra: true });
    const refused = schema.safeParse({ size: 1.5 });

    expect(z.config().jitless).toBe(true);
    expect(counter.calls).toBe(0);
    // Same results as with the default configuration: unknown keys dropped, issues listed.
    expect(accepted).toEqual({ success: true, data: { size: 32, name: 'Maquette' } });
    expect(refused.success).toBe(false);
    expect(refused.error?.issues.map((issue) => issue.path)).toEqual([['size']]);
  });
});
