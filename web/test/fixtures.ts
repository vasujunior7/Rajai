import type { Job, Offer } from '@oddjobs/contracts';

export const job: Job = {
  jobId: '01JFJ0B8PARLOURMILK0000001',
  campus: 'campus.example',
  kind: 'FETCH',
  title: 'Bring a litre of milk from the parlour',
  details: 'Toned, the blue packet.',
  pickup: 'Campus parlour',
  dropArea: 'BH-3',
  listedPrice: 40,
  deadline: '2026-12-20T14:00:00.000Z',
  status: 'OPEN',
  posterId: 'sub-asha',
  posterName: 'Asha',
  version: 1,
  createdAt: '2026-12-20T12:00:00.000Z',
  updatedAt: '2026-12-20T12:00:00.000Z',
};

export const offer: Offer = {
  jobId: job.jobId,
  runnerId: 'sub-ravi',
  runnerName: 'Ravi',
  price: 30,
  lastProposedBy: 'RUNNER',
  round: 1,
  status: 'PENDING',
  history: [{ by: 'RUNNER', price: 30, note: 'On my way back from class', at: '2026-12-20T12:05:00.000Z' }],
  version: 1,
  createdAt: '2026-12-20T12:05:00.000Z',
  updatedAt: '2026-12-20T12:05:00.000Z',
};

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
