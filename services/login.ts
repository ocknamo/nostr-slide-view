import { type Keytten, createKeytten } from 'keytten';
import type { Language } from '../types';

let current: { keytten: Keytten; lang: Language } | null = null;

/**
 * The page's single login. It also answers at `window.nostr`, which is how the
 * embedded eHagaki uploader signs with the same account.
 */
export const getLogin = (lang: Language): Keytten => {
  // The dialog's language is fixed when it is created.
  if (
    current &&
    current.lang !== lang &&
    current.keytten.accounts.value.length === 0
  ) {
    current.keytten.destroy();
    current = null;
  }
  current ??= {
    lang,
    keytten: createKeytten({
      appName: 'NostrSlide',
      locale: lang,
      theme: 'dark',
      colors: { background: '#1E293B', accent: '#8B5CF6' },
      // No "nsec": other scripts on this page (the Tailwind CDN build, eHagaki)
      // could read a secret key typed here.
      methods: ['nip07', 'nosskey', 'nip46'],
      // Posts, and upload authorization for Blossom and NIP-96 servers.
      permissions: ['sign_event:1', 'sign_event:24242', 'sign_event:27235'],
      // Other apps on the same github.io origin share this storage. Changing
      // the prefix loses saved logins.
      storagePrefix: 'nostr-slide-view:keytten:',
      windowNostr: true,
    }),
  };
  return current.keytten;
};
