import { finalizeEvent, generateSecretKey, nip19 } from 'nostr-tools';
import { describe, expect, it, vi } from 'vitest';
import type { NostrEvent } from '../types';
import { eventsToSlides } from './nostrService';
import { RELAYS } from './relays';
import { buildSlideEvent, publishSlideEvent } from './slidePublisher';

const image = (name: string) => ({
  url: `https://img.example/${name}.webp`,
  width: 1920,
  height: 1080,
  mimeType: 'image/webp',
  sha256: name.repeat(64).slice(0, 64),
});

const signed = () =>
  finalizeEvent(buildSlideEvent('t', [image('a')]), generateSecretKey());

describe('buildSlideEvent', () => {
  it('puts the title and every page, in order, into one note', () => {
    const event = buildSlideEvent(' My talk ', [image('a'), image('b')], 100);
    expect(event.kind).toBe(1);
    expect(event.created_at).toBe(100);
    expect(event.content).toBe(
      'My talk\n\nhttps://img.example/a.webp\nhttps://img.example/b.webp'
    );
    expect(event.tags[0]).toEqual([
      'imeta',
      'url https://img.example/a.webp',
      'm image/webp',
      'dim 1920x1080',
      `x ${'a'.repeat(64)}`,
    ]);
    expect(event.tags).toContainEqual(['client', 'NostrSlide']);
  });

  it('is read back as the same slides, repeated pages included', () => {
    const event = {
      ...buildSlideEvent('Title', [image('a'), image('b'), image('a')]),
      id: 'root',
      pubkey: 'me',
      sig: '',
    } as NostrEvent;
    const slides = eventsToSlides(event, []);
    expect(slides.map((slide) => slide.imageUrl)).toEqual([
      'https://img.example/a.webp',
      'https://img.example/b.webp',
      'https://img.example/a.webp?page=3',
    ]);
    expect(slides.map((slide) => slide.content)).toEqual(['Title', '', '']);
  });

  it('leaves out an empty title', () => {
    expect(buildSlideEvent('  ', [image('a')]).content).toBe(
      'https://img.example/a.webp'
    );
  });
});

describe('publishSlideEvent', () => {
  it('succeeds when one relay accepts, and names it in the nevent', async () => {
    const event = signed();
    const pool = {
      publish: vi.fn(() =>
        RELAYS.map((_, index) =>
          index === 2 ? Promise.resolve('') : Promise.reject(new Error('no'))
        )
      ),
      close: vi.fn(),
    };
    const result = await publishSlideEvent(event, pool);
    expect(result).toMatchObject({ accepted: 1, total: RELAYS.length });
    expect(nip19.decode(result.nevent).data).toMatchObject({
      id: event.id,
      author: event.pubkey,
      relays: [RELAYS[2]],
    });
    expect(pool.close).toHaveBeenCalled();
  });

  it('fails when no relay accepts', async () => {
    const pool = {
      publish: () => RELAYS.map(() => Promise.reject(new Error('no'))),
      close: vi.fn(),
    };
    await expect(publishSlideEvent(signed(), pool)).rejects.toMatchObject({
      code: 'publishFailed',
    });
    expect(pool.close).toHaveBeenCalled();
  });
});
