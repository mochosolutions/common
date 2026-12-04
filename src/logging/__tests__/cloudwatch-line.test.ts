import { formatCloudWatchLine } from '../cloudwatch-line';

const parse = (line: string): Record<string, unknown> => JSON.parse(line);

describe('formatCloudWatchLine', () => {
  it('puts level and message at the top level, where the metric filters read them', () => {
    const line = parse(
      formatCloudWatchLine({ level: 'error', message: 'Background job failed' }, 'mocho-api')
    );

    expect(line.level).toBe('error');
    expect(line.message).toBe('Background job failed');
  });

  it('adds the app name and an ISO timestamp when the entry has neither', () => {
    const line = parse(formatCloudWatchLine({ level: 'info', message: 'started' }, 'mocho-api'));

    expect(line.app).toBe('mocho-api');
    expect(typeof line.timestamp).toBe('string');
    expect(new Date(String(line.timestamp)).toISOString()).toBe(line.timestamp);
  });

  it('spreads the entry metadata into the line when metadata is given', () => {
    const line = parse(
      formatCloudWatchLine(
        { level: 'warn', message: 'Background job overdue', jobId: 'job-1', minutes: 12 },
        'mocho-api'
      )
    );

    expect(line).toMatchObject({ jobId: 'job-1', minutes: 12 });
  });

  it('keeps the app name already on the entry when the entry carries one', () => {
    const line = parse(
      formatCloudWatchLine({ level: 'info', message: 'tick', app: 'mocho-worker' }, 'mocho-api')
    );

    expect(line.app).toBe('mocho-worker');
  });

  it('writes the message unchanged when it holds non-ASCII text', () => {
    const line = parse(formatCloudWatchLine({ level: 'warn', message: 'Résumé file blocked' }, 'x'));

    expect(line.message).toBe('Résumé file blocked');
  });
});
