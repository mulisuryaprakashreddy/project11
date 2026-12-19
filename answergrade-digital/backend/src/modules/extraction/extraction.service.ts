import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

export type Progress = (percent: number, stage: string) => void;
export type ModelInfo = { id: string; installed: boolean; purpose: string };

/** A failure whose message is safe and useful to show to the teacher. */
export class WorkerError extends Error {}

/**
 * Runs the Python workers (ai/worker.py), one job at a time.
 * A 16 GB CPU-only server cannot hold two models in memory at once, so jobs wait in a queue.
 */
@Injectable()
export class ExtractionService implements OnModuleDestroy {
  private readonly logger = new Logger(ExtractionService.name);
  private readonly queue: { label: string; task: () => Promise<void> }[] = [];
  private running = false;
  private child: ChildProcess | null = null;
  private modelCache: { at: number; value: ModelInfo[] } | null = null;

  onModuleDestroy() {
    this.queue.length = 0;
    this.child?.kill();
  }

  /** Jobs ahead of a new one, including the one running now. */
  get waiting() {
    return this.queue.length + (this.running ? 1 : 0);
  }

  /** Adds a job. The task reports its own result and failure (to the database); it must not throw. */
  enqueue(label: string, task: () => Promise<void>) {
    this.queue.push({ label, task });
    void this.next();
  }

  private async next() {
    if (this.running) return;
    const job = this.queue.shift();
    if (!job) return;
    this.running = true;
    try {
      await job.task();
    } catch (error) {
      this.logger.error(`Job ${job.label} failed outside its own error handling: ${String(error)}`);
    } finally {
      this.running = false;
      void this.next();
    }
  }

  private python() {
    return (
      process.env.OCR_PYTHON ||
      resolve(process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python')
    );
  }

  /** True when the Python the workers are started with exists: a file path, or a bare name such as "python3" on PATH. */
  pythonFound() {
    const python = this.python();
    if (/[\\/]/.test(python)) return existsSync(python);
    // a bare name is looked up the way spawn() looks it up: along PATH, and Windows tries ".exe" and this folder too
    const windows = process.platform === 'win32';
    const names = windows && !/\.(exe|com)$/i.test(python) ? [python + '.exe', python + '.com', python] : [python];
    const folders = [...(windows ? ['.'] : []), ...(process.env.PATH ?? '').split(delimiter).filter(Boolean)];
    return folders.some((folder) => names.some((name) => existsSync(join(folder, name))));
  }

  /**
   * How long a worker may run, in milliseconds. `idle` is the longest silence allowed: the worker reports
   * progress for every page, so ten quiet minutes mean it is stuck, not busy. `cap` is the longest a job may
   * take in all, however busy it looks. Both can be changed in .env (WORKER_IDLE_MS, WORKER_MAX_MS).
   */
  private limits(command: string) {
    const setting = (name: string, fallback: number) => {
      const value = Number(process.env[name]);
      // a timer cannot be set further ahead than 2^31 ms; beyond that Node fires it at once
      return Number.isFinite(value) && value > 0 ? Math.min(value, 2 ** 31 - 1) : fallback;
    };
    const idle = setting('WORKER_IDLE_MS', 10 * 60_000);
    const cap = setting('WORKER_MAX_MS', 60 * 60_000);
    // listing the installed models loads no model; a minute is already far too long for it
    return command === 'models' ? { idle: Math.min(idle, 60_000), cap: Math.min(cap, 60_000) } : { idle, cap };
  }

  /**
   * Starts ai/worker.py and returns the JSON it prints. Progress lines on stderr are passed to `onProgress`.
   * A worker that stops reporting, or runs past the cap, is killed and the call fails with a WorkerError:
   * jobs run one at a time, so a stuck worker would otherwise hold up every teacher until a restart.
   */
  run<T>(args: string[], onProgress: Progress = () => {}): Promise<T> {
    return new Promise<T>((done, fail) => {
      const child = spawn(this.python(), [resolve('ai/worker.py'), ...args], {
        windowsHide: true,
        env: { ...process.env, PYTHONUTF8: '1', HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' },
      });
      this.child = child;
      const out: Buffer[] = [];
      let log = '';
      let pending = '';

      const { idle, cap } = this.limits(args[0]);
      let stopped = ''; // why the watchdog killed the worker; empty while it has not
      let giveUp: NodeJS.Timeout | undefined;
      const tooLong = () => new WorkerError('Reading took too long and was stopped. Try again, or upload a smaller file.');
      const stop = (reason: string) => {
        if (stopped) return;
        stopped = reason;
        this.logger.error(`Worker ${args[0]} was stopped: ${reason}`);
        child.kill();
        // 'close' normally follows at once; if the process cannot be killed the queue must still move on
        giveUp = setTimeout(() => { release(); fail(tooLong()); }, 5_000);
      };
      const capTimer = setTimeout(() => stop(`still running after ${Math.round(cap / 1000)} s`), cap);
      let idleTimer = setTimeout(() => stop(`no output for ${Math.round(idle / 1000)} s`), idle);
      const alive = () => {
        if (stopped) return;
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => stop(`no output for ${Math.round(idle / 1000)} s`), idle);
      };
      const release = () => {
        clearTimeout(capTimer);
        clearTimeout(idleTimer);
        clearTimeout(giveUp);
        if (this.child === child) this.child = null;
      };

      child.stdout.on('data', (chunk: Buffer) => { alive(); out.push(chunk); });
      child.stderr.on('data', (chunk: Buffer) => {
        alive();
        pending += chunk.toString('utf8');
        let newline: number;
        while ((newline = pending.indexOf('\n')) >= 0) {
          const line = pending.slice(0, newline).trim();
          pending = pending.slice(newline + 1);
          if (line.startsWith('PROGRESS ')) {
            try {
              const event = JSON.parse(line.slice(9));
              if (typeof event.percent === 'number' && typeof event.stage === 'string')
                onProgress(Math.max(0, Math.min(99, event.percent)), event.stage.slice(0, 180));
            } catch { /* not a progress line after all */ }
          } else if (line) log = (log + '\n' + line).slice(-4000);
        }
      });
      child.once('error', (error: NodeJS.ErrnoException) => {
        release();
        if (stopped) return fail(tooLong());
        fail(new WorkerError(
          error.code === 'ENOENT'
            ? 'Python was not found. Ask the administrator to create the backend virtual environment (see the README) or set OCR_PYTHON.'
            : 'The extraction worker could not be started. Ask the administrator to check the backend log.',
        ));
        this.logger.error(`Worker did not start: ${error.message}`);
      });
      child.once('close', (code) => {
        release();
        if (stopped) return fail(tooLong());
        const text = Buffer.concat(out).toString('utf8');
        let value: any = null;
        try { value = JSON.parse(text); } catch { /* handled below */ }
        if (code === 0 && value && !value.error) return done(value as T);
        const message = typeof value?.error === 'string' ? value.error : '';
        this.logger.error(`Worker ${args[0]} exited with ${code}: ${message || log || 'no output'}`);
        fail(new WorkerError(
          message || 'The extraction worker stopped without a result. The original files are kept; ask the administrator to check the backend log.',
        ));
      });
    });
  }

  /** Which models are installed. Read from the worker at most once a minute. */
  async models(): Promise<ModelInfo[]> {
    if (this.modelCache && Date.now() - this.modelCache.at < 60_000) return this.modelCache.value;
    const value = await this.run<ModelInfo[]>(['models']);
    this.modelCache = { at: Date.now(), value };
    return value;
  }

  /**
   * The handwriting reader: PaddleOCR-VL-1.6 for every language (111 languages, one model). The lines are found
   * first by PaddleOCR's PP-OCRv6 detector and read one at a time; reading a whole page in one go took 18 minutes
   * a page on this CPU. HANDWRITING_READER=none turns reading off (the teacher marks from the cut-outs).
   */
  async readerFor(_language: string): Promise<'paddleocr-vl' | 'none'> {
    return process.env.HANDWRITING_READER === 'none' ? 'none' : 'paddleocr-vl';
  }
}
