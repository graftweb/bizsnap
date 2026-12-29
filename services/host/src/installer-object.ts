import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env.js";
import { runJob } from "./packages/jobs.js";

/**
 * Runs a tenant's install jobs from an alarm, so that a job outlives the request that started it and is retried
 * when the isolate goes away half way (the job's steps are stored and skipped once done).
 */
export class Installer extends DurableObject<Env> {
  async start(tenantId: string, jobId: string): Promise<void> {
    await this.ctx.storage.put("job", { tenantId, jobId });
    await this.ctx.storage.setAlarm(Date.now());
  }

  override async alarm(): Promise<void> {
    const job = await this.ctx.storage.get<{ tenantId: string; jobId: string }>("job");
    if (!job) return;
    const row = await runJob(this.env, job.tenantId, job.jobId);
    if (!row || row.status !== "running") await this.ctx.storage.delete("job");
  }
}
