import type { WithJob } from '../db/types.ts';
import { JOBS_INTERVAL_SECONDS } from '../../shared/limits.ts';
import { readErrorClass, writeBestEffort } from '../http/safe-error-log.ts';
import { MAX_CORE_JOB_KEY, MAX_JOB_KEY, MIN_APP_JOB_KEY } from './lock.ts';

export type JobLog = (line: Readonly<Record<string, unknown>>) => void;

// Wat een taak per ronde krijgt: withJob voor elke batch, een signaal dat stop() afbreekt en de log van de runner (één regel
// per uitkomst, zonder gegevens). Een taak met meer batches start na de abort geen nieuwe batch (drainBatches doet dat al); de
// lopende batch maakt zijn transactie af.
export interface JobDeps {
  readonly withJob: WithJob;
  readonly signal: AbortSignal;
  readonly log: JobLog;
}

export interface JobDefinition {
  // Voor de log (bijv. 'core.purge' of 'app.reminders'); geen gegevens.
  readonly name: string;
  // Het taaknummer, de tweede sleutel van de advisory lock: 1–99 core, vanaf 100 de app.
  readonly key: number;
  // Tijd tussen het einde van een ronde en het begin van de volgende; standaard JOBS_INTERVAL_SECONDS.
  readonly intervalSeconds?: number;
  readonly run: (deps: JobDeps) => Promise<void>;
}

export interface JobsConfig {
  readonly core: readonly JobDefinition[];
  readonly app: readonly JobDefinition[];
  readonly withJob: WithJob;
  readonly log?: JobLog;
}

export interface JobsRunner {
  // Geen nieuwe ronde of batch meer; resolve't als elke lopende ronde klaar is.
  readonly stop: () => Promise<void>;
}

// Eén JSON-regel op stdout, net als de request-log (src/core/api/obs/request-log.ts).
const writeJobLine: JobLog = (line) => {
  writeBestEffort(console.log.bind(console), JSON.stringify(line));
};

function createJobDeps(config: JobsConfig, signal: AbortSignal): JobDeps {
  const write = config.log ?? writeJobLine;
  return {
    withJob: config.withJob,
    signal,
    log: (line) => {
      writeBestEffort(write, line);
    },
  };
}

interface KeyRange {
  readonly min: number;
  readonly max: number;
  readonly zone: 'core' | 'app';
}

function checkKey(job: JobDefinition, { min, max, zone }: KeyRange): void {
  if (!Number.isInteger(job.key) || job.key < min || job.key > max) {
    throw new Error(
      `Achtergrondtaak ${job.name}: nummer ${String(job.key)} ligt niet in ${String(min)}–${String(max)} (${zone})`,
    );
  }
}

// Bij opstart (spec achtergrondtaken, OV-C2): elk nummer uniek, core 1–99, app vanaf 100 en binnen int4.
export function validateJobs(config: Pick<JobsConfig, 'core' | 'app'>): void {
  for (const job of config.core) checkKey(job, { min: 1, max: MAX_CORE_JOB_KEY, zone: 'core' });
  for (const job of config.app) checkKey(job, { min: MIN_APP_JOB_KEY, max: MAX_JOB_KEY, zone: 'app' });
  const seen = new Set<number>();
  for (const job of [...config.core, ...config.app]) {
    if (seen.has(job.key)) throw new Error(`Achtergrondtaak ${job.name}: nummer ${String(job.key)} is al in gebruik`);
    seen.add(job.key);
  }
  for (const job of [...config.core, ...config.app]) {
    const interval = job.intervalSeconds;
    if (interval !== undefined && !(Number.isFinite(interval) && interval > 0)) {
      throw new Error(`Achtergrondtaak ${job.name}: interval moet een positief aantal seconden zijn`);
    }
  }
}

// De foutklasse zonder melding (R-SEC-02): de naam van de klasse, en voor een databasefout de SQLSTATE. Nooit message, SQL of
// adres. Drizzle verpakt de pg-fout (DrizzleQueryError met de driverfout in `cause`), dus de SQLSTATE wordt ook in een korte
// cause-keten gezocht; dan geldt de klasse van de fout die de code draagt.
const SQLSTATE = /^[0-9A-Z]{5}$/;
const MAX_CAUSE_DEPTH = 3;

export function errorClass(error: unknown): string {
  try {
    if (!(error instanceof Error)) return typeof error;
    let current: unknown = error;
    for (let depth = 0; depth <= MAX_CAUSE_DEPTH && current instanceof Error; depth += 1) {
      const code: unknown = Reflect.get(current, 'code');
      if (typeof code === 'string' && SQLSTATE.test(code)) return `${readErrorClass(current)}:${code}`;
      current = current.cause;
    }
    return readErrorClass(error);
  } catch {
    return 'Error';
  }
}

// Eén ronde van één taak; gooit nooit. Een fout wordt gelogd en stopt het proces niet (spec achtergrondtaken, AC-26).
async function runRound(job: JobDefinition, deps: JobDeps): Promise<void> {
  const started = performance.now();
  try {
    await job.run(deps);
  } catch (error) {
    deps.log({
      time: new Date().toISOString(),
      job: job.name,
      outcome: 'error',
      durationMs: Math.round(performance.now() - started),
      errorClass: errorClass(error),
    });
  }
}

// Wacht ms, of korter als het signaal afbreekt.
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

// Per taak een eigen lus: eerst direct een ronde, dan het interval ná het einde van die ronde. Zo draait een taak in dit proces
// nooit twee keer tegelijk (AC-25); over instanties heen bewaakt de advisory lock dat.
async function loop(job: JobDefinition, deps: JobDeps): Promise<void> {
  const intervalMs = (job.intervalSeconds ?? JOBS_INTERVAL_SECONDS) * 1000;
  while (!deps.signal.aborted) {
    await runRound(job, deps);
    await pause(intervalMs, deps.signal);
  }
}

// De runner in het API-proces (ADR 0050 punt 1). Maakt zelf geen verbinding: withJob komt van runServer.
export function startJobs(config: JobsConfig): JobsRunner {
  validateJobs(config);
  const controller = new AbortController();
  const deps = createJobDeps(config, controller.signal);
  const loops = [...config.core, ...config.app].map((job) => loop(job, deps));
  return {
    stop: async () => {
      controller.abort();
      await Promise.all(loops);
    },
  };
}

// Eén ronde van elke taak, parallel, en wachten tot alle klaar zijn: voor een adapter van een host die naar nul schaalt
// (ADR 0050 punt 7; de template levert geen adapter).
export async function runJobsOnce(config: JobsConfig): Promise<void> {
  validateJobs(config);
  const deps = createJobDeps(config, new AbortController().signal);
  await Promise.all([...config.core, ...config.app].map((job) => runRound(job, deps)));
}
