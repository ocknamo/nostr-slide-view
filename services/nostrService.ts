import { SimplePool } from 'nostr-tools';
import type { NostrEvent, SlideData } from '../types';
import { RELAYS } from './relays';

// Regex to find image URLs
const IMAGE_REGEX = /(https?:\/\/.*\.(?:png|jpg|jpeg|gif|webp|svg)(?:\?.*)?)/gi;

export const extractImagesFromContent = (content: string): string[] => {
  const splitted = content.split(/[\s]+/);
  const matches: string[] = [];
  splitted.forEach((c) => {
    const match = c.match(IMAGE_REGEX);
    if (match) {
      matches.push(...match);
    }
  });
  return matches ? Array.from(new Set(matches)) : []; // Remove duplicates
};

const removeUrls = (content: string, urls: string[]): string =>
  // Longest first, so that no URL is cut by another that it starts with.
  [...urls]
    .sort((a, b) => b.length - a.length)
    .reduce((text, url) => text.split(url).join(''), content)
    .trim();

/** One slide per image, from the thread's posts by the author of its root. */
export const eventsToSlides = (
  root: NostrEvent,
  replies: NostrEvent[]
): SlideData[] => {
  const events = [
    root,
    ...replies.filter(
      (reply) => reply.pubkey === root.pubkey && reply.id !== root.id
    ),
  ].sort((a, b) => a.created_at - b.created_at);

  const slides: SlideData[] = [];
  const seenImageUrls = new Set<string>();

  for (const event of events) {
    const images = extractImagesFromContent(event.content);
    // A post with several images is a deck; its text is about the whole, so
    // only the first slide gets it.
    let caption = removeUrls(event.content, images);

    for (const imageUrl of images) {
      if (seenImageUrls.has(imageUrl)) continue;
      seenImageUrls.add(imageUrl);
      slides.push({
        id: `${event.id}-${imageUrl}`,
        imageUrl,
        content: caption,
        authorPubkey: event.pubkey,
        createdAt: event.created_at,
        eventId: event.id,
      });
      caption = '';
    }
  }
  return slides;
};

export const fetchThreadSlides = async (
  input: string,
  onProgress: (count: number) => void
): Promise<SlideData[]> => {
  const pool = new SimplePool();

  try {
    let rootId = '';

    // Step 1: Clean and Resolve Root ID
    let cleanId = input.trim();
    // Support nevent1 (preferred) and note1 (fallback)
    const urlMatch = cleanId.match(/(?:nevent1|note1)[a-z0-9]+/);
    if (urlMatch) cleanId = urlMatch[0];

    const { nip19 } = await import('nostr-tools');

    try {
      const decoded = nip19.decode(cleanId);
      if (decoded.type === 'note') {
        rootId = decoded.data;
      } else if (decoded.type === 'nevent') {
        rootId = decoded.data.id;
      } else {
        rootId = cleanId; // Try as hex
      }
    } catch (e) {
      console.warn('Could not decode with nip19, trying as hex', e);
      rootId = cleanId;
    }

    // Fetch the root event
    const rootEvent = await pool.get(RELAYS, { ids: [rootId] });

    if (!rootEvent) {
      throw new Error(
        'Could not find the initial event. Please check the ID or Relays.'
      );
    }

    // Step 2: Fetch the author's replies.
    // We want events that have an 'e' tag pointing to this rootId.
    const replies = await pool.querySync(RELAYS, {
      kinds: [1],
      authors: [rootEvent.pubkey],
      '#e': [rootId],
    });

    const slides = eventsToSlides(rootEvent, replies);
    onProgress(slides.length);

    pool.close(RELAYS);
    return slides;
  } catch (error) {
    pool.close(RELAYS);
    console.error('Nostr fetch error:', error);
    throw error;
  }
};
