import { ingestProductHunt } from "./productHunt";
import { ingestGithubTrending } from "./github";
import { ingestNewsSignals } from "./news";

type IngestionName = "product_hunt" | "github" | "news";

type IngestionResult = {
  inserted?: number;
  skipped?: number;
  reason?: string;
  [key: string]: unknown;
};

async function runIngestion(
  name: IngestionName,
  fn: () => Promise<IngestionResult>,
): Promise<{ name: IngestionName; ok: boolean; result?: IngestionResult; error?: string }> {
  const startedAt = new Date().toISOString();
  console.log(JSON.stringify({ event: "ingestion_start", ingestion: name, startedAt }));

  try {
    const result = await fn();
    const finishedAt = new Date().toISOString();

    console.log(
      JSON.stringify({
        event: "ingestion_success",
        ingestion: name,
        startedAt,
        finishedAt,
        durationMs: Date.now() - new Date(startedAt).getTime(),
        result,
      }),
    );

    return { name, ok: true, result };
  } catch (error) {
    const finishedAt = new Date().toISOString();
    const message = error instanceof Error ? error.message : "unknown_error";

    console.error(
      JSON.stringify({
        event: "ingestion_failure",
        ingestion: name,
        startedAt,
        finishedAt,
        durationMs: Date.now() - new Date(startedAt).getTime(),
        error: message,
      }),
    );

    return { name, ok: false, error: message };
  }
}

export async function runAllIngestions() {
  const runStartedAt = new Date().toISOString();
  console.log(JSON.stringify({ event: "ingestion_run_start", startedAt: runStartedAt }));

  const results = [];
  results.push(await runIngestion("product_hunt", ingestProductHunt));
  results.push(await runIngestion("github", ingestGithubTrending));
  results.push(await runIngestion("news", ingestNewsSignals));

  const summary = {
    total: results.length,
    succeeded: results.filter((result) => result.ok).length,
    failed: results.filter((result) => !result.ok).length,
    results,
  };

  console.log(
    JSON.stringify({
      event: "ingestion_run_complete",
      startedAt: runStartedAt,
      finishedAt: new Date().toISOString(),
      summary,
    }),
  );

  return summary;
}
