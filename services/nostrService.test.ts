import { describe, it, expect } from 'vitest';
import type { NostrEvent } from '../types';
import { eventsToSlides, extractImagesFromContent } from './nostrService';

const event = (
  id: string,
  pubkey: string,
  created_at: number,
  content: string
): NostrEvent => ({
  id,
  pubkey,
  created_at,
  content,
  kind: 1,
  tags: [],
  sig: '',
});

describe('nostrService', () => {
  describe('extractImagesFromContent', () => {
    it('should extract multiple image URLs from content', () => {
      const content =
        'Check this out: https://example.com/image1.jpg and another one https://foo.bar/photo.png?size=large';
      const images = extractImagesFromContent(content);
      expect(images).toEqual([
        'https://example.com/image1.jpg',
        'https://foo.bar/photo.png?size=large',
      ]);
    });

    it('should return an empty array if no images found', () => {
      const content =
        'Just some text with a link to https://google.com but no image.';
      const images = extractImagesFromContent(content);
      expect(images).toEqual([]);
    });

    it('should remove duplicate image URLs', () => {
      const content =
        'Same image twice: https://site.com/img.webp and https://site.com/img.webp';
      const images = extractImagesFromContent(content);
      expect(images).toHaveLength(1);
      expect(images[0]).toBe('https://site.com/img.webp');
    });

    it('should handle various image extensions', () => {
      const content = 'List: img.png, img.JPG, img.gif, img.svg, img.webp';
      // Note: the regex requires http(s)://
      const contentWithUrls =
        'https://a.com/i.png https://b.com/i.JPG https://c.com/i.gif https://d.com/i.svg https://e.com/i.webp';
      const images = extractImagesFromContent(contentWithUrls);
      expect(images).toHaveLength(5);
    });
  });

  describe('eventsToSlides', () => {
    const root = event('root', 'me', 1, 'Intro https://a.example/1.png');

    it("uses only the author's replies, oldest first", () => {
      const slides = eventsToSlides(root, [
        event('r3', 'me', 3, 'Third https://a.example/3.png'),
        event('rx', 'someone', 2, 'Spam https://a.example/spam.png'),
        event('r2', 'me', 2, 'Second https://a.example/2.png'),
      ]);
      expect(slides.map((slide) => [slide.imageUrl, slide.content])).toEqual([
        ['https://a.example/1.png', 'Intro'],
        ['https://a.example/2.png', 'Second'],
        ['https://a.example/3.png', 'Third'],
      ]);
    });

    it('shows the text of a post with several images once, without URLs', () => {
      const slides = eventsToSlides(
        event(
          'root',
          'me',
          1,
          'Deck https://a.example/1.png https://a.example/1.png?x=2'
        ),
        []
      );
      expect(slides.map((slide) => slide.content)).toEqual(['Deck', '']);
    });
  });
});
