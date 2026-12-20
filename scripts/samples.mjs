#!/usr/bin/env node
// Fill the open board of an open-sign-up stage. Run once per stage at a time.
// node scripts/samples.mjs --stage <stage>

import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { ensureUser, signIn } from './lib/cognito.mjs';
import { SMOKE_DOMAIN } from './lib/guards.mjs';
import { Stop } from './lib/proc.mjs';
import { stack } from './lib/stack.mjs';
import { jobIdOf, nextCursorOf } from './lib/verdicts.mjs';
import { problemOf, stageOf } from './seed.mjs';

const SAMPLE_DOMAIN = 'rajai.example';
const SAMPLE_EMAIL = 'samples@' + SAMPLE_DOMAIN;
const SAMPLE_NAME = 'Rajai samples';
const BOARD = 'open';
const JOBS_ROUTE = '/v1/jobs';
const MIN_FRESH = 6;
const TARGET_FRESH = 8;
const HOUR = 60 * 60 * 1000;
const HTTP_TIMEOUT_MS = 15_000;
const VERIFY_READS = 5;
const VERIFY_GAP_MS = 500;

const TEMPLATES = [
  {
    kind: 'OTHER',
    title: 'Photocopy my lecture notes',
    details: 'Ten pages, black and white is fine. I left the originals in a blue folder at the shop.',
    pickup: 'Xerox shop',
    dropArea: 'BH-2',
    dropExact: 'Common room entrance',
    listedPrice: 40,
  },
  {
    kind: 'FETCH',
    title: 'Milk from the parlour',
    details: 'One small packet of toned milk please. The plain one is for morning chai.',
    pickup: 'Campus parlour',
    dropArea: 'BH-3',
    dropExact: 'Hostel lobby',
    listedPrice: 30,
  },
  {
    kind: 'BORROW',
    title: 'USB-C charger for an hour',
    details: 'My phone is at 4%. A cable and brick would help. I can bring them back in an hour.',
    pickup: 'Student centre',
    dropArea: 'Central library',
    dropExact: 'Main entrance',
    listedPrice: 25,
  },
  {
    kind: 'FETCH',
    title: 'Bring my hot water bag',
    details: 'I left the empty red one with my friend at the hostel desk. Can you bring it over?',
    pickup: 'BH-1 reception',
    dropArea: 'BH-3',
    dropExact: 'Hostel lobby',
    listedPrice: 50,
  },
  {
    kind: 'FETCH',
    title: 'Collect my library printouts',
    details: 'Six pages are already printed. Ask for the stapled set at the print counter.',
    pickup: 'Library print counter',
    dropArea: 'Academic block',
    dropExact: 'Benches by the stairs',
    listedPrice: 35,
  },
  {
    kind: 'FETCH',
    title: 'One hot chai from the canteen',
    details: 'Less sugar if they can do it. Please ask for a lid, it is windy outside.',
    pickup: 'Main canteen',
    dropArea: 'Student centre',
    dropExact: 'Covered steps',
    listedPrice: 20,
  },
  {
    kind: 'BORROW',
    title: 'Borrow a spare blanket tonight',
    details: 'Anything warm will do. I will return it tomorrow morning.',
    pickup: 'BH-2 common room',
    dropArea: 'BH-3',
    dropExact: 'Hostel lobby',
    listedPrice: 80,
  },
  {
    kind: 'BORROW',
    title: 'Borrow a lab coat for practical',
    details: 'Medium if you have it. I will return it after the afternoon practical.',
    pickup: 'Science block',
    dropArea: 'Chemistry lab',
    dropExact: 'Outside the lab door',
    listedPrice: 60,
  },
];

export function sampleJobs(now = Date.now()) {
  const deadline = new Date(now + 23 * HOUR).toISOString();
  return TEMPLATES.map((job) => ({ ...job, deadline }));
}

// Report only script-owned descriptions and HTTP status codes.
class SamplesError extends Error {}

async function readFreshJobs(call, poster, now) {
  const cutoff = now + 12 * HOUR;
  const jobs = new Map();
  const seenCursors = new Set();
  let cursor;

  do {
    const route = cursor === undefined ? JOBS_ROUTE : JOBS_ROUTE + '?cursor=' + encodeURIComponent(cursor);
    const result = await call(route, { as: poster });
    if (result.status !== 200) throw new SamplesError('feed HTTP ' + result.status);
    if (!Array.isArray(result.body?.jobs)) throw new SamplesError('feed returned no jobs list');

    for (const job of result.body.jobs) {
      if (job?.posterId === poster.sub && job.campus === BOARD && job.status === 'OPEN'
        && typeof job.jobId === 'string' && Date.parse(job.deadline) > cutoff) {
        jobs.set(job.jobId, job);
      }
    }

    cursor = nextCursorOf(result);
    if (cursor === undefined && result.body.nextCursor !== null) throw new SamplesError('feed returned an invalid cursor');
    if (seenCursors.has(cursor)) throw new SamplesError('feed returned a repeated cursor');
    if (cursor !== undefined) seenCursors.add(cursor);
  } while (cursor !== undefined);

  return jobs;
}

export async function refreshSamples({
  call, poster, now = Date.now, pause = sleep, log = () => {},
}) {
  const fresh = await readFreshJobs(call, poster, now());
  const before = fresh.size;
  const postedJobIds = [];
  const needed = before >= MIN_FRESH ? 0 : TARGET_FRESH - before;
  log('feed', { fresh: before, planned: needed });
  if (needed === 0) return { before, postedJobIds };

  // Keep the live list varied when only part of it needs refilling.
  const titles = new Set([...fresh.values()].map((job) => job.title));
  const toPost = sampleJobs(now()).filter((job) => !titles.has(job.title)).slice(0, needed);
  for (const body of toPost) {
    const result = await call(JOBS_ROUTE, { as: poster, method: 'POST', body });
    if (result.status !== 201) throw new SamplesError('post HTTP ' + result.status);
    const jobId = jobIdOf(result);
    const job = result.body?.job;
    if (jobId === undefined || job.campus !== BOARD || job.posterId !== poster.sub || job.status !== 'OPEN') {
      throw new SamplesError('post returned no open-board job for the sample poster');
    }
    postedJobIds.push(jobId);
    log('post', { posted: postedJobIds.length, jobId });
  }

  // The API reads the feed index. Confirm a new run can already see enough jobs.
  for (let read = 1; read <= VERIFY_READS; read += 1) {
    if (read > 1) await pause(VERIFY_GAP_MS);
    const visible = await readFreshJobs(call, poster, now());
    log('verify', { read, fresh: visible.size });
    if (visible.size >= MIN_FRESH) return { before, postedJobIds };
  }

  throw new SamplesError('feed still has fewer than six fresh samples after posting');
}

function apiCall(apiUrl) {
  const base = apiUrl.replace(/\/+$/, '');
  return async (route, { as, method = 'GET', body }) => {
    const headers = { authorization: 'Bearer ' + as.idToken };
    if (body !== undefined) headers['content-type'] = 'application/json';
    let response;
    try {
      response = await fetch(base + route, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
    } catch {
      return { status: 0 };
    }

    // The operation rejects a success response whose JSON body cannot be read.
    const parsed = await response.json().catch(() => undefined);
    return { status: response.status, body: parsed };
  };
}

const log = (step, fields = {}) => {
  const line = JSON.stringify({ step, ...fields }) + '\n';
  const stream = fields.outcome === 'failed' ? process.stderr : process.stdout;
  stream.write(line);
};

async function main() {
  const stage = stageOf(process.argv.slice(2), 'samples.mjs');
  log('stack-read');
  const deployed = await stack(stage);
  if (deployed === undefined) throw new Stop('the stage has no stack');
  const { ApiUrl: apiUrl, UserPoolId: poolId, UserPoolClientId: clientId } = deployed.outputs;
  if (!apiUrl || !poolId || !clientId) throw new Stop('the stack lacks ApiUrl, UserPoolId or UserPoolClientId');
  if (deployed.params.SignUpMode !== 'open') throw new Stop('the stage must allow open sign-up');
  const collegeDomains = (deployed.params.AllowedEmailDomains ?? '').split(',').map((domain) => domain.trim().toLowerCase());
  if (collegeDomains.includes(SAMPLE_DOMAIN) || SAMPLE_DOMAIN === SMOKE_DOMAIN) {
    throw new Stop('the sample poster would land on a separate board');
  }

  log('poster-ensure');
  const created = await ensureUser(poolId, SAMPLE_EMAIL, SAMPLE_NAME);
  log('poster-sign-in', { created: Number(created) });
  const poster = await signIn(poolId, clientId, SAMPLE_EMAIL);
  if (!poster.sub || poster.sub === 'undefined' || poster.sub === 'null') throw new Stop('the sign-in lacks a user id');

  const { before, postedJobIds } = await refreshSamples({ call: apiCall(apiUrl), poster, log });
  log('complete', { freshBefore: before, posted: postedJobIds.length });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    const reason = error instanceof SamplesError ? error.message : problemOf(error);
    log('samples', { outcome: 'failed', reason });
    process.exitCode = 1;
  });
}
