/** NC-A3: công việc nền phía giao diện — `import { useJob, runJob } from "@/lib/jobs"` */
export { cancelJob, extractJobId, fetchJob, type JobAccepted, type JobQueueName, type JobStatus, type JobView } from "./jobs-api";
export {
  JOB_EVENT_FRESH_MS,
  JOB_POLL_INTERVAL_MS,
  JobFailedError,
  clampProgress,
  isTerminalStatus,
  jobPollInterval,
  mergeJobUpdate,
} from "./job-state";
export { runJob, waitForJob, type JobWaitDeps, type RunJobOptions, type WaitForJobOptions } from "./run-job";
export { useJob, type UseJobResult } from "./use-job";
