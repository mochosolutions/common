import winston from 'winston';
import WinstonCloudWatch from 'winston-cloudwatch';
import { closeLogger, createLogger } from '../create-logger';

const transportsOf = (config: Parameters<typeof createLogger>[0]): winston.transport[] =>
  (createLogger(config) as winston.Logger).transports;

const hasCloudWatch = (transports: winston.transport[]): boolean =>
  transports.some((transport) => transport instanceof WinstonCloudWatch);

describe('createLogger', () => {
  it('adds the CloudWatch transport when the environment is production and a log group is set', () => {
    const transports = transportsOf({
      environment: 'production',
      cloudwatchLogGroup: '/mochosolutions/api/dev',
      awsRegion: 'us-east-1',
    });

    expect(hasCloudWatch(transports)).toBe(true);
    expect(transports).toHaveLength(2);
  });

  it('logs to the console only when no log group is set', () => {
    const transports = transportsOf({ environment: 'production' });

    expect(hasCloudWatch(transports)).toBe(false);
    expect(transports).toHaveLength(1);
  });

  it('logs to the console only when the environment is not production', () => {
    const transports = transportsOf({
      environment: 'development',
      cloudwatchLogGroup: '/mochosolutions/api/dev',
    });

    expect(hasCloudWatch(transports)).toBe(false);
  });
});

describe('closeLogger', () => {
  const productionLogger = () =>
    createLogger({
      environment: 'production',
      cloudwatchLogGroup: '/mochosolutions/api/dev',
      awsRegion: 'us-east-1',
    });

  const cloudWatchOf = (logger: ReturnType<typeof createLogger>): WinstonCloudWatch => {
    const transport = (logger as winston.Logger).transports.find(
      (candidate) => candidate instanceof WinstonCloudWatch
    );
    if (!(transport instanceof WinstonCloudWatch)) {
      throw new Error('no CloudWatch transport');
    }
    return transport;
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('flushes and stops the CloudWatch transport when the logger has one', async () => {
    const logger = productionLogger();
    const kthxbye = jest
      .spyOn(cloudWatchOf(logger), 'kthxbye')
      .mockImplementation((callback) => callback(undefined as unknown as Error));

    await closeLogger(logger);

    expect(kthxbye).toHaveBeenCalledTimes(1);
  });

  it('resolves and writes one stderr line when the last upload fails', async () => {
    const logger = productionLogger();
    jest
      .spyOn(cloudWatchOf(logger), 'kthxbye')
      .mockImplementation((callback) => callback(new Error('throttled')));
    const stderr = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);

    await expect(closeLogger(logger)).resolves.toBeUndefined();
    expect(stderr).toHaveBeenCalledWith('CloudWatch: last log lines not sent: throttled\n');
  });

  it('closes the transport only once when called twice', async () => {
    const logger = productionLogger();
    const kthxbye = jest
      .spyOn(cloudWatchOf(logger), 'kthxbye')
      .mockImplementation((callback) => callback(undefined as unknown as Error));

    await closeLogger(logger);
    await closeLogger(logger);

    expect(kthxbye).toHaveBeenCalledTimes(1);
  });

  it('resolves at once when the logger has no CloudWatch transport', async () => {
    await expect(closeLogger(createLogger({ environment: 'development' }))).resolves.toBeUndefined();
  });
});
