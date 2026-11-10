import 'server-only';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /(secret|token|authorization|password|signature|cookie|api[-_]?key)/i;
const MAX_DEPTH = 4;
const MAX_ARRAY_ITEMS = 20;
const MAX_STRING_LENGTH = 2_000;

function resolveLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL?.trim().toLowerCase();

  if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error') {
    return raw;
  }

  return 'info';
}

function redactValue(value: unknown, depth: number): unknown {
  if (value === null) {
    return null;
  }

  switch (typeof value) {
    case 'number':
    case 'boolean':
      return value;
    case 'string':
      return value.length > MAX_STRING_LENGTH
        ? `${value.slice(0, MAX_STRING_LENGTH)}…[truncated]`
        : value;
    case 'object':
      break;
    default:
      return String(value);
  }

  if (depth >= MAX_DEPTH) {
    return '[truncated]';
  }

  if (value instanceof Error) {
    return { name: value.name, message: value.message };
  }

  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => redactValue(item, depth + 1));
  }

  const source = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};

  for (const [key, item] of Object.entries(source)) {
    output[key] = SENSITIVE_KEY_PATTERN.test(key)
      ? '[redacted]'
      : redactValue(item, depth + 1);
  }

  return output;
}

function write(level: LogLevel, message: string, context?: unknown): void {
  if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[resolveLevel()]) {
    return;
  }

  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    message,
    context: context === undefined ? undefined : redactValue(context, 0),
  });

  if (level === 'error') {
    console.error(line);
    return;
  }

  if (level === 'warn') {
    console.warn(line);
    return;
  }

  console.log(line);
}

export function logDebug(message: string, context?: unknown): void {
  write('debug', message, context);
}

export function logInfo(message: string, context?: unknown): void {
  write('info', message, context);
}

export function logWarn(message: string, context?: unknown): void {
  write('warn', message, context);
}

export function logError(message: string, context?: unknown): void {
  write('error', message, context);
}
