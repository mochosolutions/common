/**
 * The JSON line the CloudWatch transport writes for one log entry.
 *
 * Its shape is a contract: CloudWatch metric filters in the apps' Terraform match on the top-level
 * `level` and `message` fields (`{ $.level = "error" }`, `{ $.message = "Background relay heartbeat" }`),
 * and alarms fire from those counts. Change a field name here and an alarm goes quiet without any error.
 */

import type { LogEntry } from 'winston';

export const formatCloudWatchLine = (entry: LogEntry, appName: string): string => {
  const { level, message, ...meta } = entry;

  // `meta` comes last, as it did with the old transport, so an `app` already on the entry is kept.
  return JSON.stringify({
    level,
    message,
    timestamp: new Date().toISOString(),
    app: appName,
    ...meta,
  });
};
