/**
 * Job queue — one job per (template x variant), which is the natural unit of
 * parallelism: generate, render and validate all belong to the same variant.
 *
 * This is an in-process pool rather than BullMQ so the project runs with no
 * Redis. The surface is deliberately narrow (`enqueue`, `onIdle`, `size`) so
 * swapping in a real broker later touches only this file.
 */
export class JobQueue {
  private queued: Array<() => Promise<void>> = [];
  private active = 0;
  private idleWaiters: Array<() => void> = [];

  constructor(private readonly concurrency: number) {}

  enqueue<T>(job: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queued.push(async () => {
        try {
          resolve(await job());
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
      this.pump();
    });
  }

  private pump(): void {
    while (this.active < this.concurrency && this.queued.length > 0) {
      const job = this.queued.shift()!;
      this.active += 1;
      void job().finally(() => {
        this.active -= 1;
        if (this.active === 0 && this.queued.length === 0) {
          for (const waiter of this.idleWaiters.splice(0)) waiter();
        }
        this.pump();
      });
    }
  }

  get size(): number {
    return this.active + this.queued.length;
  }

  /** Resolves when nothing is running or waiting. */
  onIdle(): Promise<void> {
    if (this.size === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }
}
