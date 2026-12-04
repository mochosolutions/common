import winston from 'winston';
import WinstonCloudWatch from 'winston-cloudwatch';
import { createLogger } from '../create-logger';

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
