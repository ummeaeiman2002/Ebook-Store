const baseUrl = (process.env.LOAD_BASE_URL ?? "http://127.0.0.1:3100").replace(
  /\/$/,
  "",
);
const paths = (process.env.LOAD_PATHS ?? "/,/ebooks,/privacy,/terms")
  .split(",")
  .map((path) => path.trim())
  .filter(Boolean);
const total = Number.parseInt(process.env.LOAD_REQUESTS ?? "200", 10);
const concurrency = Number.parseInt(process.env.LOAD_CONCURRENCY ?? "20", 10);
const timeoutMs = Number.parseInt(process.env.LOAD_TIMEOUT_MS ?? "15000", 10);

if (!Number.isFinite(total) || total < 1) {
  throw new Error("LOAD_REQUESTS must be a positive integer.");
}

if (!Number.isFinite(concurrency) || concurrency < 1) {
  throw new Error("LOAD_CONCURRENCY must be a positive integer.");
}

const results = [];
let nextIndex = 0;

async function worker() {
  while (nextIndex < total) {
    const index = nextIndex;
    nextIndex += 1;
    const path = paths[index % paths.length];
    const startedAt = performance.now();

    try {
      const response = await fetch(`${baseUrl}${path}`, {
        redirect: "manual",
        headers: { Accept: "text/html" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      await response.arrayBuffer();
      results.push({
        path,
        status: response.status,
        ok: response.status < 500,
        durationMs: performance.now() - startedAt,
        error: null,
      });
    } catch (error) {
      results.push({
        path,
        status: 0,
        ok: false,
        durationMs: performance.now() - startedAt,
        error: error instanceof Error ? error.message : "request failed",
      });
    }
  }
}

const startedAt = performance.now();
await Promise.all(
  Array.from({ length: Math.min(concurrency, total) }, () => worker()),
);
const elapsedMs = performance.now() - startedAt;

const durations = results.map((result) => result.durationMs).sort((a, b) => a - b);
const percentile = (value) => {
  if (durations.length === 0) return 0;
  const index = Math.min(
    durations.length - 1,
    Math.ceil((value / 100) * durations.length) - 1,
  );
  return durations[index];
};

const statusCounts = {};
for (const result of results) {
  const key = result.status === 0 ? "network-error" : String(result.status);
  statusCounts[key] = (statusCounts[key] ?? 0) + 1;
}

const failures = results.filter((result) => !result.ok);

console.log(
  JSON.stringify(
    {
      baseUrl,
      paths,
      requests: total,
      concurrency,
      elapsedMs: Math.round(elapsedMs),
      requestsPerSecond: Number((results.length / (elapsedMs / 1000)).toFixed(2)),
      statusCounts,
      latencyMs: {
        p50: Math.round(percentile(50)),
        p95: Math.round(percentile(95)),
        p99: Math.round(percentile(99)),
        max: Math.round(durations.at(-1) ?? 0),
      },
      failures: failures.slice(0, 10),
      failedRequests: failures.length,
    },
    null,
    2,
  ),
);

if (failures.length > 0) {
  process.exitCode = 1;
}
