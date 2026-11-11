/**
 * Global configuration of Zod for the application: schemas are validated by the plain
 * interpreter of Zod, never by code it generates at run time. Exposes nothing: importing
 * this file applies the configuration.
 *
 * By default, each object schema checks once whether the browser lets it compile a
 * faster parser, by calling `new Function`. The Content Security Policy of the published
 * site (`content-security-policy.ts`) forbids that call: Zod catches the refusal and
 * falls back to its interpreter, but the browser still logs a policy violation. With
 * `jitless`, the check is skipped altogether. What a schema accepts, refuses and returns
 * does not change; only the speed of validating many objects would, and the application
 * validates one document at a time (a project file, the automatic save).
 *
 * The check runs when an object schema is created, that is when the file declaring it is
 * loaded: this file must therefore be the first import of the entry point
 * (`src/main.tsx`), before anything that declares a schema.
 */
import { z } from 'zod';

z.config({ jitless: true });
