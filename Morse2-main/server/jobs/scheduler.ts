import cron from "node-cron";
import { runAllIngestions } from "../ingestion/runAllIngestions";

let isIngestionRunInProgress = false;
let isSchedulerInitialized = false;

async function executeIngestionJob() {
  if (isIngestionRunInProgress) {
    console.log(
      JSON.stringify({
        event: "scheduler_skip_overlap",
        job: "run_all_ingestions",
        timestamp: new Date().toISOString(),
      }),
    );
    return;
  }

  isIngestionRunInProgress = true;
  const startedAt = new Date().toISOString();

  console.log(
    JSON.stringify({
      event: "scheduler_job_start",
      job: "run_all_ingestions",
      startedAt,
    }),
  );

  try {
    const summary = await runAllIngestions();
    console.log(
      JSON.stringify({
        event: "scheduler_job_complete",
        job: "run_all_ingestions",
        startedAt,
        finishedAt: new Date().toISOString(),
        summary,
      }),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown_error";
    console.error(
      JSON.stringify({
        event: "scheduler_job_error",
        job: "run_all_ingestions",
        startedAt,
        finishedAt: new Date().toISOString(),
        error: message,
      }),
    );
  } finally {
    isIngestionRunInProgress = false;
  }
}

export function startScheduler() {
  if (isSchedulerInitialized) {
    return;
  }

  isSchedulerInitialized = true;

  cron.schedule("*/30 * * * *", () => {
    void executeIngestionJob();
  });

  console.log(
    JSON.stringify({
      event: "scheduler_initialized",
      schedule: "*/30 * * * *",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      timestamp: new Date().toISOString(),
    }),
  );
}

startScheduler();
