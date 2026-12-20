import type { Job, Offer } from '@oddjobs/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Component as Mine } from '../src/routes/Mine';
import { job, json, offer } from './fixtures';
import { renderScreen } from './render';

// The screen is signed in as Ravi.
const later = new Date(Date.now() + 42 * 60_000).toISOString();
const earlier = new Date(Date.now() - 20 * 60_000).toISOString();
const id = (last: string) => `01JFJ0B8ZX6Y4T9W3V2N1M0KQ${last}`;

const mine = (last: string, title: string, rest: Partial<Job> = {}): Job => ({ ...job, jobId: id(last), title, posterId: 'sub-ravi', posterName: 'Ravi', deadline: later, ...rest });
const withMeera = { runnerId: 'sub-meera', runnerName: 'Meera Nair', agreedPrice: 35, handoffCode: '4821' };
const forAsha = (last: string, title: string, rest: Partial<Job> = {}): Job => ({ ...job, jobId: id(last), title, deadline: later, runnerId: 'sub-ravi', runnerName: 'Ravi', agreedPrice: 30, ...rest });
const offered = (last: string, title: string, jobRest: Partial<Job>, offerRest: Partial<Offer>) => ({
  job: { ...job, jobId: id(last), title, deadline: later, ...jobRest },
  offer: { ...offer, jobId: id(last), ...offerRest },
});

const everything = {
  posted: [
    mine('B', 'Noodles from the back gate'),
    mine('C', 'Charger for the night', { ...withMeera, status: 'ASSIGNED' }),
    mine('D', 'Hot water for a flask', { deadline: earlier }),
    mine('E', 'Muffler from hall 3', { ...withMeera, status: 'DONE' }),
    mine('F', 'Notes for the quiz', { status: 'CANCELLED' }),
    mine('G', 'Blanket from the laundry', { ...withMeera, status: 'PICKED_UP' }),
  ],
  running: [forAsha('H', 'Print twelve pages', { status: 'DONE' }), forAsha('J', 'Ginger tea and a bun', { status: 'ASSIGNED' }), forAsha('K', 'Carry a carton', { status: 'PICKED_UP' })],
  offered: [
    offered('M', 'Room heater for one night', {}, { price: 45, lastProposedBy: 'RUNNER' }),
    offered('N', 'Scientific calculator', {}, { price: 35, lastProposedBy: 'POSTER', round: 2 }),
    offered('P', 'Game controller', {}, { status: 'DECLINED' }),
    offered('Q', 'Bread and butter', { status: 'ASSIGNED', runnerId: 'sub-meera', runnerName: 'Meera' }, {}),
  ],
};
const nothing = { posted: [], running: [], offered: [] };

const show = (body: unknown) => renderScreen(<Mine />, async () => json(200, body), '/mine');
const rows = () => within(screen.getByRole('tabpanel')).getAllByRole('link');
const titles = () => rows().map((row) => within(row).getByRole('heading').textContent);

describe('my jobs', () => {
  it('reads the jobs of the person and lists the ones they posted, each as a row that opens its job page', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => json(200, everything));
    renderScreen(<Mine />, fetch, '/mine');

    expect(await screen.findByRole('tab', { name: /^Posted/, selected: true })).toBeInTheDocument();
    expect(String(fetch.mock.calls[0]![0])).toBe('https://api.example.test/v1/jobs/mine');
    const row = screen.getByRole('link', { name: /Noodles from the back gate/ });
    expect(row).toHaveAttribute('href', `/jobs/${id('B')}`);
    expect(row).toHaveTextContent('₹40');
    expect(row).toHaveTextContent('On the board');
  });

  it('says where each posted job stands in plain words, and puts the ones that need the person first', async () => {
    show(everything);
    await screen.findByRole('tab', { name: /^Posted/, selected: true });

    expect(titles()).toEqual(['Charger for the night', 'Blanket from the laundry', 'Noodles from the back gate', 'Hot water for a flask', 'Muffler from hall 3', 'Notes for the quiz']);
    const [coming, pickedUp, open, late, done, cancelled] = rows();
    expect(coming).toHaveTextContent('Meera is coming');
    expect(coming).toHaveTextContent('Needs you');
    expect(coming).toHaveTextContent('Have your code ready for the door');
    expect(coming).toHaveTextContent('₹35');
    expect(pickedUp).toHaveTextContent('Meera picked it up');
    expect(pickedUp).toHaveTextContent('Needs you');
    expect(open).toHaveTextContent('On the board');
    expect(open).not.toHaveTextContent('Needs you');
    expect(late).toHaveTextContent('Ran out of time');
    expect(done).toHaveTextContent('Done');
    expect(cancelled).toHaveTextContent('Cancelled');
  });

  it('says how many offers wait for the poster on an open job, and puts that job with the ones that need the person', async () => {
    show({ ...everything, waiting: { [id('B')]: 2 } });
    await screen.findByRole('tab', { name: /^Posted/, selected: true });

    const row = screen.getByRole('link', { name: /Noodles from the back gate/ });
    expect(row).toHaveTextContent('2 offers to answer');
    expect(row).toHaveTextContent('Needs you');
    expect(row).not.toHaveTextContent('On the board');
    // It joins the group that needs the person, which keeps the order of the API.
    expect(titles().slice(0, 3)).toEqual(['Noodles from the back gate', 'Charger for the night', 'Blanket from the laundry']);
  });

  it('says one offer in the singular', async () => {
    show({ ...everything, waiting: { [id('B')]: 1 } });
    expect(await screen.findByRole('link', { name: /Noodles from the back gate/ })).toHaveTextContent('1 offer to answer');
  });

  it('lists the jobs the person runs behind the second tab, with the pickup and the code to type first', async () => {
    show(everything);

    await userEvent.click(await screen.findByRole('tab', { name: /^Running/ }));

    expect(screen.getByRole('tab', { name: /^Running/ })).toHaveAttribute('aria-selected', 'true');
    expect(titles()).toEqual(['Ginger tea and a bun', 'Carry a carton', 'Print twelve pages']);
    const [toPickUp, toHandOver, done] = rows();
    expect(toPickUp).toHaveTextContent('Pick it up');
    expect(toPickUp).toHaveTextContent('Needs you');
    expect(toHandOver).toHaveTextContent('Picked up');
    expect(toHandOver).toHaveTextContent("Type Asha's code at the door");
    expect(toHandOver).toHaveTextContent('Needs you');
    expect(done).toHaveTextContent('Done');
    expect(done).not.toHaveTextContent('Needs you');
    expect(done).toHaveAttribute('href', `/jobs/${id('H')}`);
  });

  it('lists the offers of the person behind the third tab, with the one that waits for their answer first', async () => {
    show(everything);

    await userEvent.click(await screen.findByRole('tab', { name: /^Offers/ }));

    expect(titles()).toEqual(['Scientific calculator', 'Room heater for one night', 'Game controller', 'Bread and butter']);
    const [myTurn, waiting, declined, taken] = rows();
    expect(myTurn).toHaveTextContent('Your turn');
    expect(myTurn).toHaveTextContent('Asha asks for ₹35');
    expect(myTurn).toHaveTextContent('Needs you');
    expect(waiting).toHaveTextContent('Waiting for Asha');
    expect(waiting).toHaveTextContent('You asked for ₹45');
    expect(declined).toHaveTextContent('Asha said no');
    expect(taken).toHaveTextContent('Someone else took it');
  });

  it('shows the assignment and agreed price on an offer when the same runner claimed it', async () => {
    const claimed = forAsha('J', 'Ginger tea and a bun', { status: 'ASSIGNED', agreedPrice: 40 });
    const pending = { ...offer, jobId: claimed.jobId, runnerId: 'sub-ravi', price: 30 };
    show({ ...nothing, running: [claimed], offered: [{ job: claimed, offer: pending }] });

    await userEvent.click(await screen.findByRole('tab', { name: /^Offers/ }));
    const row = screen.getByRole('link', { name: /Ginger tea and a bun/ });
    expect(row).toHaveTextContent('Pick it up');
    expect(row).toHaveTextContent('₹40');
    expect(row).toHaveTextContent('Needs you');
  });

  it('puts a job that is done or over after the ones still under way', async () => {
    show({ ...nothing, posted: [mine('E', 'Muffler from hall 3', { ...withMeera, status: 'DONE' }), mine('F', 'Notes for the quiz', { status: 'CANCELLED' }), mine('B', 'Noodles from the back gate')] });
    await screen.findByRole('tab', { name: /^Posted/, selected: true });

    expect(titles()).toEqual(['Noodles from the back gate', 'Muffler from hall 3', 'Notes for the quiz']);
  });

  it('names a group that needs the person on its tab, for a screen reader too', async () => {
    show({ posted: [mine('B', 'Noodles from the back gate')], running: [forAsha('J', 'Ginger tea and a bun', { status: 'ASSIGNED' })], offered: [] });

    expect(await screen.findByRole('tab', { name: 'Running 1, needs you' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Posted 1' })).toBeInTheDocument();
  });

  it('counts each group on its tab', async () => {
    show(everything);

    expect(await screen.findByRole('tab', { name: /^Posted/ })).toHaveTextContent('6');
    expect(screen.getByRole('tab', { name: /^Running/ })).toHaveTextContent('3');
    expect(screen.getByRole('tab', { name: /^Offers/ })).toHaveTextContent('4');
  });

  it('opens on the group that needs the person, when the jobs they posted do not', async () => {
    show({ posted: [mine('B', 'Noodles from the back gate')], running: [forAsha('J', 'Ginger tea and a bun', { status: 'ASSIGNED' })], offered: [] });

    expect(await screen.findByRole('tab', { name: /^Running/, selected: true })).toBeInTheDocument();
    expect(titles()).toEqual(['Ginger tea and a bun']);
  });

  it('moves between the tabs with the arrow keys', async () => {
    show(everything);
    const first = await screen.findByRole('tab', { name: /^Posted/ });

    first.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: /^Running/ })).toHaveFocus();
    expect(screen.getByRole('tab', { name: /^Running/ })).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('tab', { name: /^Offers/ })).toHaveFocus();
  });

  it('shows an empty state for each group that says what to do next', async () => {
    show(nothing);

    expect(await screen.findByRole('heading', { name: 'Nothing posted yet' })).toBeInTheDocument();
    expect(within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Post a job' })).toHaveAttribute('href', '/post');

    await userEvent.click(screen.getByRole('tab', { name: /^Running/ }));
    expect(screen.getByRole('heading', { name: 'You are not running a job' })).toBeInTheDocument();
    expect(within(screen.getByRole('tabpanel')).getByRole('link', { name: 'See the board' })).toHaveAttribute('href', '/');

    await userEvent.click(screen.getByRole('tab', { name: /^Offers/ }));
    expect(screen.getByRole('heading', { name: 'No offers yet' })).toBeInTheDocument();
    expect(within(screen.getByRole('tabpanel')).getByRole('link', { name: 'See the board' })).toHaveAttribute('href', '/');
  });

  it('shows the error banner with a retry when the read fails, and the list after the retry', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementation(async () => json(200, everything));
    renderScreen(<Mine />, fetch, '/mine');

    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach Rajai");
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('link', { name: /Noodles from the back gate/ })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names the loading state for a screen reader while the answer is on its way', () => {
    renderScreen(<Mine />, () => new Promise<Response>(() => {}), '/mine');
    expect(screen.getByRole('status')).toHaveTextContent('Loading your jobs');
  });
});
