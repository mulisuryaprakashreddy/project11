import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ideasOf, judgePrompt, judgeSchema, JUDGE_SYSTEM, pointMarks, type IdeaResult } from '../../common/structure/judge-rules.js';
import type { ValuePoint } from '../../common/structure/types.js';

export type PointMark = { marks: number; evidence: string | null };

/**
 * Marks written answers by meaning with a small language model that runs on this computer (Qwen3.5-4B in
 * llama.cpp). Nothing leaves the machine. The model server is started on first use and stopped again after it
 * has been idle for a while, so its memory is free for reading sheets.
 *
 * Environment: JUDGE_URL (a server that is already running), JUDGE_SERVER and JUDGE_MODEL (what to start),
 * JUDGE_THREADS, JUDGE_IDLE_MS (0: never stopped), JUDGE_WARM=true to start the model with the server (no wait at
 * the first sheet), JUDGE=off to switch marking by meaning off.
 */
@Injectable()
export class JudgeService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(JudgeService.name);
  private readonly port = Number(process.env.JUDGE_PORT || 3022);
  private readonly url = process.env.JUDGE_URL || `http://127.0.0.1:${this.port}`;
  private readonly server = resolve(process.env.JUDGE_SERVER || 'ai/model-storage/judge/llama/llama-server' + (process.platform === 'win32' ? '.exe' : ''));
  private readonly model = resolve(process.env.JUDGE_MODEL || 'ai/model-storage/judge/Qwen3.5-4B-Q4_K_M.gguf');
  private readonly idleMs = Number(process.env.JUDGE_IDLE_MS || 10 * 60_000);
  private child: ChildProcess | null = null;
  private starting: Promise<boolean> | null = null;
  private idle: NodeJS.Timeout | null = null;

  /** False when marking by meaning is switched off or the model is not installed: the teacher then ticks. */
  get enabled() {
    return process.env.JUDGE !== 'off' && (!!process.env.JUDGE_URL || (existsSync(this.server) && existsSync(this.model)));
  }

  /** With JUDGE_WARM=true the model is loaded as the server starts, in the background: the first sheet does not wait for it. */
  onApplicationBootstrap() {
    if (process.env.JUDGE_WARM !== 'true' || !this.enabled) return;
    void this.ready().then((ok) => {
      this.logger.log(ok ? 'The marking model is ready' : 'The marking model could not be started; written answers will wait for the teacher');
      if (ok) this.touch();
    });
  }

  onModuleDestroy() {
    this.child?.kill();
  }

  private async healthy() {
    try {
      const res = await fetch(this.url + '/health', { signal: AbortSignal.timeout(2000) });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** The model server, running. Started here when it is not; false when it cannot be. */
  private ready(): Promise<boolean> {
    return (this.starting ??= (async () => {
      if (await this.healthy()) return true;
      if (process.env.JUDGE_URL || !this.enabled) return false;
      this.logger.log('Starting the marking model');
      const threads = process.env.JUDGE_THREADS || '6';
      this.child = spawn(this.server, [
        '-m', this.model, '--host', '127.0.0.1', '--port', String(this.port), '-t', threads, '-c', '8192',
        '--jinja', '--chat-template-kwargs', '{"enable_thinking":false}', '--no-webui',
      ], { stdio: 'ignore', windowsHide: true });
      this.child.on('exit', () => { this.child = null; this.starting = null; });
      for (let i = 0; i < 120; i++) {
        if (await this.healthy()) return true;
        if (!this.child) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
      this.logger.error('The marking model did not start');
      this.child?.kill();
      return false;
    })().then((ok) => { if (!ok) this.starting = null; return ok; }));
  }

  private touch() {
    if (this.idle) clearTimeout(this.idle);
    if (!this.child || this.idleMs <= 0) return;
    this.idle = setTimeout(() => { this.logger.log('Stopping the idle marking model'); this.child?.kill(); }, this.idleMs);
    this.idle.unref();
  }

  /**
   * The marks for each of a question's value points, from what the student wrote. null for the whole question
   * when the model could not be asked: those points stay with the teacher.
   */
  async mark(question: string, points: ValuePoint[], answer: string): Promise<PointMark[] | null> {
    if (!(await this.ready())) return null;
    const per = points.map((p) => ideasOf(p.content.map((b) => (b.type === 'text' ? b.text : b.type === 'formula' ? b.latex : '')).join(' ')));
    const all = per.flatMap((x) => x.items);
    if (!all.length) return null;
    try {
      const res = await fetch(this.url + '/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(5 * 60_000),
        body: JSON.stringify({
          temperature: 0,
          max_tokens: 120 + 60 * all.length,
          response_format: { type: 'json_schema', json_schema: { name: 'marks', schema: judgeSchema(all.length) } },
          messages: [
            { role: 'system', content: JUDGE_SYSTEM },
            { role: 'user', content: judgePrompt(question, all, answer) },
          ],
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { choices: { message: { content: string } }[] };
      const results = (JSON.parse(data.choices[0].message.content) as { ideas: IdeaResult[] }).ideas;
      let at = 0;
      return per.map((ideas, i) => {
        const mine = results.slice(at, (at += ideas.items.length));
        return pointMarks(ideas, mine, points[i].marks, answer);
      });
    } catch (error) {
      this.logger.warn(`Marking by meaning failed: ${String(error)}`);
      this.starting = null; // asked again next time: the server may have stopped
      return null;
    } finally {
      this.touch();
    }
  }
}
