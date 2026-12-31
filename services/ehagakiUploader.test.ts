import { describe, expect, it, vi } from 'vitest';
import {
  type UploadedImage,
  selectEhagakiAccount,
  uploadAll,
} from './ehagakiUploader';

const files = ['1', '2', '3'].map((name) => new File([name], `${name}.png`));
const urlOf = (file: File) => ({
  url: `https://img.example/${file.name}`,
});
const named = (name: string) => Object.assign(new Error(name), { name });

describe('uploadAll', () => {
  it('uploads one at a time and keeps the order', async () => {
    let active = 0;
    let peak = 0;
    const upload = vi.fn(async (file: File) => {
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return urlOf(file);
    });
    const onProgress = vi.fn();
    const result = await uploadAll(
      files,
      new Map(),
      { upload },
      onProgress,
      new AbortController().signal
    );
    expect(result).toEqual(files.map(urlOf));
    expect(peak).toBe(1);
    expect(onProgress).toHaveBeenLastCalledWith(3, 3);
  });

  it('continues after a failure without repeating finished pages', async () => {
    const uploaded = new Map<File, UploadedImage>();
    const upload = vi
      .fn(async (file: File) => urlOf(file))
      .mockImplementationOnce(async (file) => urlOf(file))
      .mockRejectedValueOnce(named('upload_failed'));
    const { signal } = new AbortController();
    const run = () => uploadAll(files, uploaded, { upload }, vi.fn(), signal);

    await expect(run()).rejects.toMatchObject({ code: 'uploadFailed' });
    expect(uploaded.size).toBe(1);
    await expect(run()).resolves.toEqual(files.map(urlOf));
    expect(upload.mock.calls.map(([file]) => file.name)).toEqual([
      '1.png',
      '2.png',
      '2.png',
      '3.png',
    ]);
  });

  it('stops when aborted', async () => {
    const controller = new AbortController();
    const upload = vi.fn(async (file: File) => {
      controller.abort();
      return urlOf(file);
    });
    await expect(
      uploadAll(files, new Map(), { upload }, vi.fn(), controller.signal)
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['login_required', 'loginRequired'],
    ['unsupported_media', 'unsupportedImage'],
    ['disconnected', 'uploadFailed'],
  ])('reports %s as %s', async (name, code) => {
    const upload = () => Promise.reject(named(name));
    const { signal } = new AbortController();
    await expect(
      uploadAll(files, new Map(), { upload }, vi.fn(), signal)
    ).rejects.toMatchObject({ code });
  });

  it('refuses a URL that the viewer would not show', async () => {
    const upload = async () => ({ url: 'https://img.example/no-extension' });
    const { signal } = new AbortController();
    await expect(
      uploadAll(files, new Map(), { upload }, vi.fn(), signal)
    ).rejects.toMatchObject({ code: 'uploadFailed' });
  });
});

describe('selectEhagakiAccount', () => {
  const accounts = 'ehagaki.web-component.v1:nostr-accounts';
  const active = 'ehagaki.web-component.v1:nostr-active-account';
  const createStorage = (initial: Record<string, string> = {}) => {
    const data = new Map(Object.entries(initial));
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    } as Storage;
  };

  it('selects the account and keeps the others', () => {
    const other = { pubkeyHex: 'other', type: 'nip46', addedAt: 1 };
    const storage = createStorage({
      [accounts]: JSON.stringify([other]),
      [active]: 'other',
    });
    selectEhagakiAccount('me', storage);
    selectEhagakiAccount('me', storage);
    expect(storage.getItem(active)).toBe('me');
    const saved = JSON.parse(storage.getItem(accounts) as string);
    expect(saved).toHaveLength(2);
    expect(saved[0]).toEqual(other);
    expect(saved[1]).toMatchObject({ pubkeyHex: 'me', type: 'nip07' });
  });

  it('starts over when the saved list cannot be read', () => {
    const storage = createStorage({ [accounts]: '{broken' });
    selectEhagakiAccount('me', storage);
    expect(JSON.parse(storage.getItem(accounts) as string)).toHaveLength(1);
  });
});
