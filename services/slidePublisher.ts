import { type Event, type EventTemplate, SimplePool, nip19 } from 'nostr-tools';
import { RELAYS } from './relays';
import { SlideError } from './slideError';

export const CLIENT_NAME = 'NostrSlide';

export interface SlideImage {
  url: string;
  width: number;
  height: number;
  mimeType?: string;
  sha256?: string;
}

/**
 * Pages that look the same have the same content-addressed URL, and the
 * viewer shows each URL once. A query keeps them apart.
 */
const withUniqueUrls = (images: SlideImage[]): SlideImage[] => {
  const seen = new Set<string>();
  return images.map((image, index) => {
    if (!seen.has(image.url)) {
      seen.add(image.url);
      return image;
    }
    const url = new URL(image.url);
    url.searchParams.set('page', String(index + 1));
    seen.add(url.href);
    return { ...image, url: url.href };
  });
};

/** One note with every page, in order. */
export const buildSlideEvent = (
  title: string,
  images: SlideImage[],
  createdAt = Math.floor(Date.now() / 1000)
): EventTemplate => {
  const pages = withUniqueUrls(images);
  const urls = pages.map((page) => page.url).join('\n');
  return {
    kind: 1,
    created_at: createdAt,
    content: [title.trim(), urls].filter(Boolean).join('\n\n'),
    tags: [
      ...pages.map((page) => [
        'imeta',
        `url ${page.url}`,
        ...(page.mimeType ? [`m ${page.mimeType}`] : []),
        `dim ${page.width}x${page.height}`,
        ...(page.sha256 ? [`x ${page.sha256}`] : []),
      ]),
      ['client', CLIENT_NAME],
    ],
  };
};

export interface PublishedSlides {
  nevent: string;
  accepted: number;
  total: number;
}

/** Succeeds when at least one relay takes the event. */
export const publishSlideEvent = async (
  event: Event,
  pool: Pick<SimplePool, 'publish' | 'close'> = new SimplePool()
): Promise<PublishedSlides> => {
  try {
    const results = await Promise.allSettled(pool.publish(RELAYS, event));
    const accepted = RELAYS.filter(
      (_, index) => results[index].status === 'fulfilled'
    );
    if (accepted.length === 0) throw new SlideError('publishFailed');
    return {
      nevent: nip19.neventEncode({
        id: event.id,
        author: event.pubkey,
        kind: event.kind,
        relays: accepted.slice(0, 2),
      }),
      accepted: accepted.length,
      total: RELAYS.length,
    };
  } finally {
    pool.close(RELAYS);
  }
};
