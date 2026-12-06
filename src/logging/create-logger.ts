/**
 * Logger Factory
 * Creates configured Winston logger instances with optional CloudWatch transport
 */

import winston from 'winston';
import WinstonCloudWatch from 'winston-cloudwatch';
import { formatCloudWatchLine } from './cloudwatch-line';
import type { LoggerPort } from './logger-port';

/**
 * Log metadata that can be attached to any log entry
 */
export type LogMeta = Record<string, unknown>;

/**
 * Logger interface for dependency injection
 * Extends LoggerPort with debug, since Winston-backed implementations support it
 */
export interface Logger extends LoggerPort {
  debug(message: string, meta?: LogMeta): void;
}

/**
 * Configuration options for logger factory
 */
export interface LoggerConfig {
  /** Log level (debug, info, warn, error) */
  level?: string;
  /** Application name for log metadata */
  appName?: string;
  /** Environment (development, production) */
  environment?: string;
  /** CloudWatch Log Group name (e.g., /mochosolutions/api/prod) */
  cloudwatchLogGroup?: string;
  /** AWS Region for CloudWatch */
  awsRegion?: string;
  /** Additional labels to attach to all logs */
  labels?: Record<string, string>;
}

/**
 * Default configuration values
 */
export const DEFAULT_LOGGER_CONFIG: Required<LoggerConfig> = {
  level: 'info',
  appName: 'mocho-api',
  environment: 'development',
  cloudwatchLogGroup: '',
  awsRegion: 'us-east-1',
  labels: {},
};

/**
 * Console format for development (pretty-printed)
 */
const devConsoleFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.printf(({ level, message, timestamp, ...meta }) => {
    const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    return `${String(timestamp)} [${level}]: ${String(message)}${metaStr}`;
  })
);

/**
 * Console format for production (JSON)
 */
const prodConsoleFormat = winston.format.combine(winston.format.timestamp(), winston.format.json());

/**
 * Creates a configured Winston logger instance
 * @param config Logger configuration options
 * @returns Configured logger instance
 */
export function createLogger(config: LoggerConfig = {}): Logger {
  const mergedConfig = { ...DEFAULT_LOGGER_CONFIG, ...config };
  const { level, appName, environment, cloudwatchLogGroup, awsRegion } = mergedConfig;

  const isProduction = environment === 'production';

  // Base transports - always include console
  const transports: winston.transport[] = [
    new winston.transports.Console({
      format: isProduction ? prodConsoleFormat : devConsoleFormat,
    }),
  ];

  // Add CloudWatch transport in production when log group is configured
  if (isProduction && cloudwatchLogGroup) {
    // AWS SDK v3 underneath. The log group is made by Terraform, so the transport never creates
    // one (`ensureLogGroup: false`); it only lists, creates and writes to its stream, which is all
    // the apps' IAM users allow (logs:DescribeLogStreams, logs:CreateLogStream, logs:PutLogEvents).
    transports.push(
      new WinstonCloudWatch({
        logGroupName: cloudwatchLogGroup,
        logStreamName: `api-${new Date().toISOString().split('T')[0]}`,
        ensureLogGroup: false,
        awsRegion,
        messageFormatter: (entry) => formatCloudWatchLine(entry, appName),
      })
    );
  }

  const logger = winston.createLogger({
    level,
    defaultMeta: { app: appName },
    transports,
  });

  const cloudWatch = transports.find((transport) => transport instanceof WinstonCloudWatch);
  if (cloudWatch instanceof WinstonCloudWatch) {
    cloudWatchTransports.set(logger, cloudWatch);
  }

  return logger;
}

/**
 * The CloudWatch transport of each logger `createLogger` made. The transport starts an upload
 * timer with its first log line and keeps it until `kthxbye`, so a process that logged anything
 * cannot exit on its own until `closeLogger` runs.
 */
const cloudWatchTransports = new WeakMap<Logger, WinstonCloudWatch>();

/**
 * Sends the logger's buffered CloudWatch lines and stops its upload timer, so a one-shot process
 * (a migration, a seed) can exit. Pass the logger `createLogger` returned, not a child. Never
 * rejects: a failed upload is reported on stderr and the timer is stopped either way. A logger with
 * no CloudWatch transport, or one already closed, resolves at once.
 */
export const closeLogger = (logger: Logger): Promise<void> => {
  const cloudWatch = cloudWatchTransports.get(logger);
  if (!cloudWatch) {
    return Promise.resolve();
  }
  cloudWatchTransports.delete(logger);
  return new Promise((resolve) => {
    cloudWatch.kthxbye((error) => {
      if (error) {
        process.stderr.write(`CloudWatch: last log lines not sent: ${error.message}\n`);
      }
      resolve();
    });
  });
};

/**
 * Creates a child logger with additional context
 * Useful for request-scoped logging with correlation IDs
 */
export function createChildLogger(
  parentLogger: Logger,
  defaultMeta: Record<string, unknown>
): Logger {
  // Winston logger supports child() method
  if ('child' in parentLogger && typeof parentLogger.child === 'function') {
    return (parentLogger as winston.Logger).child(defaultMeta);
  }

  // Fallback: wrap the parent logger with default meta
  return {
    info: (message, meta) => parentLogger.info(message, { ...defaultMeta, ...meta }),
    warn: (message, meta) => parentLogger.warn(message, { ...defaultMeta, ...meta }),
    error: (message, meta) => parentLogger.error(message, { ...defaultMeta, ...meta }),
    debug: (message, meta) => parentLogger.debug(message, { ...defaultMeta, ...meta }),
  };
}
