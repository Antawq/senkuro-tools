import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createPageLoop, type PageFeature, type PageFrame } from '../utils/shared/page-loop';
import { DEFAULT_SETTINGS } from '../utils/shared/settings';
import { databaseOf } from './helpers/database';

const database = databaseOf({});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const cardLink = (slug: string): HTMLAnchorElement => {
  const link = document.createElement('a');
  link.className = 'card-collect';
  link.href = `/cards/${slug}`;
  return link;
};

const slugsOf = (frame: PageFrame) => frame.cards.map((card) => card.getAttribute('href')?.split('/').pop());

const setup = (...features: PageFeature[]) => {
  const frames: (() => void)[] = [];
  const seen: PageFrame[] = [];
  const spy: PageFeature = { name: 'spy', place: '*', sync: (frame) => void seen.push(frame) };
  const loop = createPageLoop({
    root: document.body,
    nextFrame: (run) => void frames.push(run),
    readInputs: () => ({ database, names: null, packs: null, settings: DEFAULT_SETTINGS }),
  });
  loop.start([...features, spy]);
  const runFrames = () => frames.splice(0).forEach((run) => run());
  return { frames, seen, loop, runFrames };
};

beforeEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '<main></main>';
});

describe('createPageLoop', () => {
  it('runs every feature once in the frame after the page changed, however many changes there were', async () => {
    const { frames, seen, loop, runFrames } = setup();
    document.body.append(document.createElement('p'));
    await settle();
    document.body.append(document.createElement('p'));
    await settle();
    expect(frames).toHaveLength(1);
    expect(seen).toHaveLength(0);
    runFrames();
    expect(seen).toEqual([{ database, names: null, packs: null, settings: DEFAULT_SETTINGS, cards: [] }]);
    loop.stop();
  });

  it('notices a changed text', async () => {
    document.body.innerHTML = '<p>one</p>';
    const { frames, loop } = setup();
    (document.querySelector('p')?.firstChild as Text).data = 'two';
    await settle();
    expect(frames).toHaveLength(1);
    loop.stop();
  });

  it('hands over the cards that came since the last frame, alone or inside other nodes, once each', async () => {
    const { seen, loop, runFrames } = setup();
    const row = document.createElement('div');
    row.append(cardLink('inside'));
    document.body.append(cardLink('alone'), row);
    await settle();
    document.body.append(row);
    await settle();
    runFrames();
    document.body.append(document.createElement('p'));
    await settle();
    runFrames();
    expect(seen.map(slugsOf)).toEqual([['alone', 'inside'], []]);
    loop.stop();
  });

  it('does not wake up from what the features draw themselves', async () => {
    const draw: PageFeature = { name: 'draw', place: 'main', sync: () => document.body.append(document.createElement('i')) };
    const { frames, seen, loop, runFrames } = setup(draw);
    document.body.append(document.createElement('p'));
    await settle();
    runFrames();
    await settle();
    expect(document.querySelectorAll('i')).toHaveLength(1);
    expect(frames).toHaveLength(0);
    expect(seen).toHaveLength(1);
    loop.stop();
  });

  it('keeps the cards the page added right before a frame', () => {
    const { seen, loop, runFrames } = setup();
    loop.schedule();
    document.body.append(cardLink('last-moment'));
    runFrames();
    expect(seen.map(slugsOf)).toEqual([['last-moment']]);
    loop.stop();
  });

  it('goes over every card of the page at once on a full pass and leaves nothing for the next frame', async () => {
    document.body.append(cardLink('old'));
    const { seen, loop, runFrames } = setup();
    document.body.append(cardLink('new'));
    loop.syncAll();
    expect(seen.map(slugsOf)).toEqual([['old', 'new']]);
    await settle();
    loop.schedule();
    runFrames();
    expect(seen.map(slugsOf)).toEqual([['old', 'new'], []]);
    loop.stop();
  });

  it('runs the features after a broken one and names the broken one', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = new Error('broke');
    const broken: PageFeature = {
      name: 'broken',
      place: 'main',
      sync: () => {
        throw failure;
      },
    };
    const { seen, loop } = setup(broken);
    loop.syncAll();
    expect(seen).toHaveLength(1);
    expect(logged).toHaveBeenCalledExactlyOnceWith('SenkuTools: feature broken failed', failure);
    loop.stop();
  });

  it('runs a feature while its place is on the page, and once more after the place is gone', () => {
    const sync = vi.fn<PageFeature['sync']>();
    const { loop } = setup({ name: 'window', place: '.window', sync });
    loop.syncAll();
    expect(sync).not.toHaveBeenCalled();
    document.body.insertAdjacentHTML('beforeend', '<div class="window"></div>');
    loop.syncAll();
    loop.syncAll();
    expect(sync).toHaveBeenCalledTimes(2);
    document.querySelector('.window')?.remove();
    loop.syncAll();
    loop.syncAll();
    expect(sync).toHaveBeenCalledTimes(3);
    loop.stop();
  });

  it('may be asked for a frame before it has its features, and gives them that frame', () => {
    const frames: (() => void)[] = [];
    const loop = createPageLoop({
      root: document.body,
      nextFrame: (run) => void frames.push(run),
      readInputs: () => ({ database, names: null, packs: null, settings: DEFAULT_SETTINGS }),
    });
    const sync = vi.fn<PageFeature['sync']>();
    loop.schedule();
    loop.start([{ name: 'late', place: 'main', sync }]);
    expect(sync).not.toHaveBeenCalled();
    frames.forEach((run) => run());
    expect(sync).toHaveBeenCalledTimes(1);
    loop.stop();
  });

  it('is silent once it is stopped', async () => {
    const { frames, loop } = setup();
    loop.stop();
    document.body.append(document.createElement('p'));
    await settle();
    expect(frames).toHaveLength(0);
  });
});
