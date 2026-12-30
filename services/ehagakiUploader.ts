import type { Language } from '../types';
import { extractImagesFromContent } from './nostrService';
import { SlideError, isAbortError } from './slideError';

// eHagaki's published build, copied here by scripts/fetchEhagaki.mjs.
const EHAGAKI_BASE = `${import.meta.env.BASE_URL}ehagaki/`;

// Only so that eHagaki does not look up and use the account's own relays; it
// refuses the whole list over one relay that it knows to be gone.
const EHAGAKI_RELAYS = ['wss://yabu.me/', 'wss://nos.lol/'];

const READY_TIMEOUT_MS = 60_000;

export interface UploadedImage {
  url: string;
  mimeType?: string;
  sha256?: string;
}

/** The part of eHagaki's `<ehagaki-composer>` (Full) that is used here. */
interface EhagakiComposerElement extends HTMLElement {
  assetBase: string | null;
  autoLogin: boolean;
  relays?: { url: string; read: boolean; write: boolean }[];
  whenReady(): Promise<void>;
  setSettings(settings: Record<string, unknown>): Promise<unknown>;
  uploadFile(
    file: File,
    options?: { signal?: AbortSignal }
  ): Promise<UploadedImage>;
}

export interface Uploader {
  upload(file: File, signal: AbortSignal): Promise<UploadedImage>;
  destroy(): void;
}

const loadModule = async () => {
  if (customElements.get('ehagaki-composer')) return;
  // An absolute URL, so that Vite leaves this file of public/ alone.
  const url = new URL(`${EHAGAKI_BASE}ehagaki-composer.js`, location.origin);
  await import(/* @vite-ignore */ url.href);
};

/**
 * eHagaki prefers the account it saved last over the one `window.nostr` answers
 * for, and then fails to sign after a switch. Selects the current account in
 * its storage, and keeps the others: apps on the same origin may share them.
 */
export const selectEhagakiAccount = (pubkey: string, storage: Storage) => {
  const accountsKey = 'ehagaki.web-component.v1:nostr-accounts';
  let accounts: { pubkeyHex?: string }[] = [];
  try {
    const saved = JSON.parse(storage.getItem(accountsKey) ?? '[]');
    if (Array.isArray(saved)) accounts = saved;
  } catch {
    // Unreadable: start a new list.
  }
  if (!accounts.some((account) => account?.pubkeyHex === pubkey)) {
    storage.setItem(
      accountsKey,
      JSON.stringify([
        ...accounts,
        { pubkeyHex: pubkey, type: 'nip07', addedAt: Date.now() },
      ])
    );
  }
  storage.setItem('ehagaki.web-component.v1:nostr-active-account', pubkey);
};

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('eHagaki did not start in time.')),
      ms
    );
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });

/**
 * Starts eHagaki inside `container`, signed in as `pubkey`, which is who
 * `window.nostr` has to answer for. Only one can exist per page; destroy it before the account
 * changes, because it keeps the account it started with.
 */
export const createUploader = async (
  container: HTMLElement,
  pubkey: string,
  lang: Language
): Promise<Uploader> => {
  try {
    await loadModule();
  } catch (error) {
    throw new SlideError('uploaderFailed', { cause: error });
  }
  selectEhagakiAccount(pubkey, localStorage);
  const composer = document.createElement(
    'ehagaki-composer'
  ) as EhagakiComposerElement;
  composer.assetBase = EHAGAKI_BASE;
  composer.autoLogin = true;
  composer.relays = EHAGAKI_RELAYS.map((url) => ({
    url,
    read: true,
    write: true,
  }));
  composer.style.display = 'block';
  composer.style.height = '100%';
  // `high` also makes eHagaki convert to WebP, in browsers that cannot too.
  const settings = composer.setSettings({
    locale: lang,
    themeMode: 'dark',
    imageQualityLevel: 'high',
    showMascot: false,
  });
  settings.catch(() => undefined);
  container.append(composer);
  try {
    await withTimeout(composer.whenReady(), READY_TIMEOUT_MS);
    await settings;
  } catch (error) {
    composer.remove();
    throw new SlideError('uploaderFailed', { cause: error });
  }
  return {
    upload: (file, signal) => composer.uploadFile(file, { signal }),
    destroy: () => composer.remove(),
  };
};

const toUploadError = (error: unknown): unknown => {
  if (isAbortError(error)) return error;
  const name = error instanceof Error ? error.name : '';
  if (name === 'login_required') {
    return new SlideError('loginRequired', { cause: error });
  }
  if (name === 'unsupported_media') {
    return new SlideError('unsupportedImage', { cause: error });
  }
  return new SlideError('uploadFailed', { cause: error });
};

/**
 * Uploads the files that `uploaded` does not have yet, one after another
 * (eHagaki takes one at a time), and records each there. After a failure or an
 * abort, calling it again with the same map continues where it stopped.
 */
export const uploadAll = async (
  files: File[],
  uploaded: Map<File, UploadedImage>,
  uploader: Pick<Uploader, 'upload'>,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal
): Promise<UploadedImage[]> => {
  for (const [index, file] of files.entries()) {
    onProgress(index, files.length);
    if (uploaded.has(file)) continue;
    signal.throwIfAborted();
    try {
      const image = await uploader.upload(file, signal);
      // The viewer finds slides by their URL; do not publish one it misses.
      if (extractImagesFromContent(image.url)[0] !== image.url) {
        throw new Error(`Not recognized as an image URL: ${image.url}`);
      }
      uploaded.set(file, image);
    } catch (error) {
      throw toUploadError(error);
    }
  }
  onProgress(files.length, files.length);
  return files.map((file) => uploaded.get(file) as UploadedImage);
};
