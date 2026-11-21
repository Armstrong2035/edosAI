import { chromium, type Browser, type Page } from "playwright";
import { config } from "../config.js";

let browserPromise: Promise<Browser> | null = null;

async function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = chromium.launch({
      args: ["--font-render-hinting=none", "--disable-lcd-text"],
    });
  }
  return browserPromise;
}

/**
 * A small pool of reusable pages. Launching Chromium once and holding N pages
 * open is the difference between ~1s and ~40ms per slide.
 */
class PagePool {
  private idle: Page[] = [];
  private waiters: Array<(page: Page) => void> = [];
  private created = 0;

  constructor(private readonly size: number) {}

  async acquire(): Promise<Page> {
    const existing = this.idle.pop();
    if (existing) return existing;

    if (this.created < this.size) {
      this.created += 1;
      try {
        const browser = await getBrowser();
        return await browser.newPage();
      } catch (err) {
        this.created -= 1;
        throw err;
      }
    }

    return new Promise<Page>((resolve) => this.waiters.push(resolve));
  }

  release(page: Page): void {
    const waiter = this.waiters.shift();
    if (waiter) waiter(page);
    else this.idle.push(page);
  }

  /** Drops a page that errored, so a broken page never re-enters rotation. */
  async discard(page: Page): Promise<void> {
    this.created -= 1;
    await page.close().catch(() => undefined);

    const waiter = this.waiters.shift();
    if (!waiter) return;

    this.created += 1;
    try {
      const browser = await getBrowser();
      waiter(await browser.newPage());
    } catch {
      this.created -= 1;
    }
  }

  async closeAll(): Promise<void> {
    await Promise.all(this.idle.map((p) => p.close().catch(() => undefined)));
    this.idle = [];
    this.created = 0;
  }
}

const pool = new PagePool(config.renderConcurrency);

export async function withPage<T>(fn: (page: Page) => Promise<T>): Promise<T> {
  const page = await pool.acquire();
  try {
    const result = await fn(page);
    pool.release(page);
    return result;
  } catch (err) {
    await pool.discard(page);
    throw err;
  }
}

export async function shutdownBrowser(): Promise<void> {
  await pool.closeAll();
  if (browserPromise) {
    const browser = await browserPromise.catch(() => null);
    await browser?.close().catch(() => undefined);
    browserPromise = null;
  }
}
