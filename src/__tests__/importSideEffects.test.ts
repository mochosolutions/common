/**
 * Regression guard: importing the package root must not touch the host process.
 *
 * `events/RabbitMQWrapper.ts` used to construct a singleton at module load whose constructor
 * registered `SIGINT`/`SIGTERM` handlers calling `process.exit()`. Because this package is
 * CommonJS (no tree-shaking), `import { BadRequestError } from '@mocho/common'` installed those
 * handlers in every consuming process.
 */
describe('package root import', () => {
  it('registers no process signal handlers when the root barrel is imported', () => {
    const before = {
      SIGINT: process.listenerCount('SIGINT'),
      SIGTERM: process.listenerCount('SIGTERM'),
    };

    require('../index');

    expect({
      SIGINT: process.listenerCount('SIGINT'),
      SIGTERM: process.listenerCount('SIGTERM'),
    }).toEqual(before);
  });
});
