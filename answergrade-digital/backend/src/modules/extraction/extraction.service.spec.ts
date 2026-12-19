// The watchdog around the Python worker, and the check that Python exists.
// The worker is replaced by a small Node script, so these tests need neither Python nor a model:
// spawn() still starts a real process, which is what has to be killed.
import { basename, dirname } from 'node:path';

const stand = vi.hoisted(() => ({ script: '', children: [] as import('node:child_process').ChildProcess[] }));
vi.mock('node:child_process', async (original) => {
  const real = await original<typeof import('node:child_process')>();
  return {
    ...real,
    spawn: (_command: string, _args: string[], options: object) => {
      const child = real.spawn(process.execPath, ['-e', stand.script], options);
      stand.children.push(child);
      return child;
    },
  };
});

import { ExtractionService, WorkerError } from './extraction.service.js';

// what the stand-in worker does
const SILENT = 'setInterval(() => {}, 1000)'; // runs for ever and says nothing
const progress = (percent: number) => `process.stderr.write('PROGRESS ' + JSON.stringify({ percent: ${percent}, stage: 'page' }) + '\\n')`;
/** Reports progress every 100 ms; after `ticks` reports it prints its result and ends (never, when ticks is 0). */
const busy = (ticks: number) =>
  `let n = 0; setInterval(() => { ${progress(10)}; if (++n === ${ticks}) { process.stdout.write('{"ok":true}'); process.exit(0); } }, 100)`;

const exited = (child: import('node:child_process').ChildProcess) =>
  child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise<void>((done) => child.once('exit', () => done()));

describe('the worker watchdog', () => {
  const saved = { ...process.env };
  let service: ExtractionService;
  beforeEach(() => {
    service = new ExtractionService();
    stand.children.length = 0;
  });
  afterEach(() => {
    for (const child of stand.children) child.kill();
    process.env = { ...saved };
  });

  it('returns the result of a worker that finishes in time', async () => {
    stand.script = `${progress(40)}; process.stdout.write('{"pages":2}')`;
    const seen: [number, string][] = [];
    await expect(service.run(['sheet'], (percent, stage) => seen.push([percent, stage]))).resolves.toEqual({ pages: 2 });
    expect(seen).toEqual([[40, 'page']]);
  });

  it('kills a worker that has gone silent and fails with a message for the teacher', async () => {
    process.env.WORKER_IDLE_MS = '300';
    stand.script = SILENT;
    const started = Date.now();
    const failure = await service.run(['sheet']).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WorkerError);
    expect((failure as Error).message).toBe('Reading took too long and was stopped. Try again, or upload a smaller file.');
    expect(Date.now() - started).toBeLessThan(4000);
    await exited(stand.children[0]);
    expect(stand.children[0].killed).toBe(true);
  });

  it('lets a slow worker go on for as long as it keeps reporting', async () => {
    process.env.WORKER_IDLE_MS = '400';
    stand.script = busy(10); // a full second of work: more than twice the idle limit
    await expect(service.run(['sheet'])).resolves.toEqual({ ok: true });
  });

  it('stops a worker at the absolute cap even while it keeps reporting', async () => {
    process.env.WORKER_IDLE_MS = '400';
    process.env.WORKER_MAX_MS = '700';
    stand.script = busy(0);
    await expect(service.run(['sheet'])).rejects.toThrow('Reading took too long');
    await exited(stand.children[0]);
  });

  it('falls back to the default limits when the settings are not numbers', async () => {
    process.env.WORKER_IDLE_MS = 'soon';
    process.env.WORKER_MAX_MS = '-5';
    stand.script = busy(3); // would be killed at once if "-5" or NaN were used as a limit
    await expect(service.run(['sheet'])).resolves.toEqual({ ok: true });
  });

  it('moves on to the next job in the queue after a stuck one', async () => {
    process.env.WORKER_IDLE_MS = '300';
    const order: string[] = [];
    const second = new Promise<void>((done) => {
      service.enqueue('stuck', async () => {
        stand.script = SILENT;
        await service.run(['sheet']).then(() => order.push('stuck: ok'), (error: Error) => order.push('stuck: ' + error.message.slice(0, 21)));
      });
      service.enqueue('next', async () => {
        stand.script = `process.stdout.write('{"pages":1}')`;
        order.push('next: ' + JSON.stringify(await service.run(['sheet'])));
        done();
      });
    });
    expect(service.waiting).toBe(2);
    await second;
    expect(order).toEqual(['stuck: Reading took too long', 'next: {"pages":1}']);
    await new Promise((done) => setImmediate(done)); // the queue marks itself free after the task returns
    expect(service.waiting).toBe(0);
  });

  it('still reports a worker that fails on its own with its own message', async () => {
    stand.script = `process.stdout.write('{"error":"Password-protected PDFs are not supported."}'); process.exit(1)`;
    await expect(service.run(['paper'])).rejects.toThrow('Password-protected PDFs are not supported.');
  });
});

describe('pythonFound', () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });
  const service = new ExtractionService();

  it('accepts a full path to an existing file', () => {
    process.env.OCR_PYTHON = process.execPath;
    expect(service.pythonFound()).toBe(true);
    process.env.OCR_PYTHON = process.execPath + '-missing';
    expect(service.pythonFound()).toBe(false);
  });

  it('accepts a bare command name that is on PATH', () => {
    // the Node running this test stands in for "python3": a program known only by its name
    process.env.PATH = dirname(process.execPath);
    process.env.OCR_PYTHON = basename(process.execPath).replace(/\.exe$/i, '');
    expect(service.pythonFound()).toBe(true);
    process.env.OCR_PYTHON = basename(process.execPath);
    expect(service.pythonFound()).toBe(true);
  });

  it('rejects a bare command name that is not on PATH', () => {
    process.env.OCR_PYTHON = 'no-such-python-anywhere';
    expect(service.pythonFound()).toBe(false);
    process.env.PATH = '';
    process.env.OCR_PYTHON = basename(process.execPath).replace(/\.exe$/i, '');
    expect(service.pythonFound()).toBe(false);
  });
});
