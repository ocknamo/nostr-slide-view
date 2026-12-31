import type { Keytten, KeyttenSession } from 'keytten';
import type { Event } from 'nostr-tools';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icons } from '../constants';
import {
  type UploadedImage,
  type Uploader,
  createUploader,
  uploadAll,
} from '../services/ehagakiUploader';
import { getLogin } from '../services/login';
import { type RenderedPage, renderPdf } from '../services/pdfRenderer';
import { SlideError, type SlideErrorCode } from '../services/slideError';
import {
  type PublishedSlides,
  buildSlideEvent,
  publishSlideEvent,
} from '../services/slidePublisher';
import { translations } from '../translations';
import type { Language } from '../types';

interface PdfCreatorProps {
  lang: Language;
  onBack: () => void;
  onOpen: (nevent: string) => void;
}

type Phase =
  | 'select'
  | 'rendering'
  | 'review'
  | 'starting'
  | 'uploading'
  | 'publishing'
  | 'done';

type PreviewPage = RenderedPage & { previewUrl: string };

const WORKING: Phase[] = ['starting', 'uploading', 'publishing'];

const shareUrlOf = (nevent: string) => {
  const url = new URL(window.location.href);
  url.searchParams.set('id', nevent);
  return url.toString();
};

export const PdfCreator: React.FC<PdfCreatorProps> = ({
  lang,
  onBack,
  onOpen,
}) => {
  const t = translations[lang].create;
  const [phase, setPhase] = useState<Phase>('select');
  const [pages, setPages] = useState<PreviewPage[]>([]);
  const [title, setTitle] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [errorCode, setErrorCode] = useState<SlideErrorCode | null>(null);
  const [published, setPublished] = useState<PublishedSlides | null>(null);
  const [copied, setCopied] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [session, setSession] = useState<KeyttenSession | null>(null);

  const loginRef = useRef<Keytten | null>(null);
  const uploaderHostRef = useRef<HTMLDivElement>(null);
  const uploaderRef = useRef<Promise<Uploader> | null>(null);
  const uploadedRef = useRef(new Map<File, UploadedImage>());
  // Kept so that a retry sends the same post, not a second one.
  const signedRef = useRef<Event | null>(null);
  const operationRef = useRef<AbortController | null>(null);

  const stopUploader = useCallback(() => {
    operationRef.current?.abort();
    uploaderRef.current?.then((uploader) => uploader.destroy()).catch(() => {});
    uploaderRef.current = null;
    signedRef.current = null;
  }, []);

  useEffect(() => {
    const login = getLogin(lang);
    loginRef.current = login;
    let pubkey: string | null = null;
    const unsubscribe = login.session.subscribe((next) => {
      // The uploader and a signed post belong to the account they began with.
      if (pubkey !== null && pubkey !== next.pubkey) stopUploader();
      pubkey = next.pubkey;
      setSession(next);
    });
    login.restore().catch((error) => console.warn('Login restore:', error));
    return () => {
      unsubscribe();
      stopUploader();
    };
  }, [lang, stopUploader]);

  useEffect(
    () => () => {
      for (const page of pages) URL.revokeObjectURL(page.previewUrl);
    },
    [pages]
  );

  const startUploader = useCallback(
    (pubkey: string) => {
      if (!uploaderRef.current) {
        const starting = createUploader(
          uploaderHostRef.current as HTMLDivElement,
          pubkey,
          lang
        );
        uploaderRef.current = starting;
        starting.catch(() => {
          if (uploaderRef.current === starting) uploaderRef.current = null;
        });
      }
      return uploaderRef.current;
    },
    [lang]
  );

  // The settings are eHagaki's own screen, so it has to run to show them.
  useEffect(() => {
    if (!settingsOpen || !session?.canSign) return;
    startUploader(session.pubkey).catch((error) => {
      console.error(error);
      setErrorCode('uploaderFailed');
    });
  }, [settingsOpen, session, startUploader]);

  const fail = (error: unknown, fallback: SlideErrorCode) => {
    console.error(error);
    setErrorCode(error instanceof SlideError ? error.code : fallback);
  };

  const beginOperation = () => {
    operationRef.current?.abort();
    const controller = new AbortController();
    operationRef.current = controller;
    setErrorCode(null);
    return controller.signal;
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const signal = beginOperation();
    setPhase('rendering');
    setProgress({ done: 0, total: 0 });
    try {
      const rendered = await renderPdf(
        file,
        (done, total) => setProgress({ done, total }),
        signal
      );
      signal.throwIfAborted();
      uploadedRef.current.clear();
      signedRef.current = null;
      setPages(
        rendered.map((page) => ({
          ...page,
          previewUrl: URL.createObjectURL(page.file),
        }))
      );
      setTitle(file.name.replace(/\.pdf$/i, ''));
      setAgreed(false);
      setPhase('review');
    } catch (error) {
      if (signal.aborted) return;
      setPages([]);
      setPhase('select');
      fail(error, 'renderFailed');
    }
  };

  const handlePublish = async () => {
    const login = loginRef.current;
    if (!login) return;
    if (!login.session.value.canSign) {
      setErrorCode(null);
      const result = await login.open();
      if (!result.ok || !login.session.value.canSign) return;
    }
    const signal = beginOperation();
    try {
      if (!signedRef.current) {
        setPhase('starting');
        setProgress({ done: 0, total: 0 });
        const uploader = await startUploader(login.session.value.pubkey);
        signal.throwIfAborted();

        setPhase('uploading');
        const uploaded = await uploadAll(
          pages.map((page) => page.file),
          uploadedRef.current,
          uploader,
          (done, total) => setProgress({ done, total }),
          signal
        );
        signal.throwIfAborted();

        setPhase('publishing');
        const event = buildSlideEvent(
          title,
          pages.map(({ width, height }, index) => ({
            ...uploaded[index],
            width,
            height,
          }))
        );
        try {
          const signed = await login.signEvent(event);
          signal.throwIfAborted();
          signedRef.current = signed;
        } catch (error) {
          if (signal.aborted) throw signal.reason;
          throw new SlideError('signFailed', { cause: error });
        }
      }
      setPhase('publishing');
      setPublished(await publishSlideEvent(signedRef.current));
      setPhase('done');
    } catch (error) {
      // A newer attempt owns the screen.
      if (operationRef.current?.signal !== signal) return;
      setPhase('review');
      if (!signal.aborted) fail(error, 'uploadFailed');
    }
  };

  const copyShareUrl = async () => {
    if (!published) return;
    try {
      await navigator.clipboard.writeText(shareUrlOf(published.nevent));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (error) {
      console.error(error);
    }
  };

  const openAccount = () => {
    const login = loginRef.current;
    if (!login) return;
    const opened = session?.isAuthenticated
      ? login.openAccount()
      : login.open();
    Promise.resolve(opened).catch((error) => console.error(error));
  };

  const isWorking = WORKING.includes(phase);
  const remaining = pages.filter(
    (page) => !uploadedRef.current.has(page.file)
  ).length;
  const percent = progress.total ? (progress.done / progress.total) * 100 : 0;
  const statusText = {
    rendering: t.rendering,
    starting: t.starting,
    uploading: t.uploading,
    publishing: t.publishing,
  }[phase as string];

  const primaryButton =
    'w-full flex justify-center py-5 px-6 text-lg font-bold rounded-2xl text-white shadow-xl transition bg-gradient-to-r from-nostr-primary to-fuchsia-600 hover:brightness-110 disabled:from-gray-700 disabled:to-gray-700 disabled:text-gray-400 disabled:cursor-not-allowed focus:ring-4 focus:ring-white/20';
  const secondaryButton =
    'px-5 py-3 rounded-xl text-sm font-bold bg-white/10 border border-white/10 hover:bg-white/20 transition focus:ring-2 focus:ring-white';

  return (
    <main className="min-h-screen bg-nostr-dark text-white p-6">
      <div className="mx-auto w-full max-w-3xl space-y-8">
        <header className="flex items-center justify-between gap-4">
          <button
            onClick={onBack}
            disabled={isWorking}
            className={`${secondaryButton} flex items-center gap-2 disabled:opacity-40`}
          >
            <Icons.ChevronLeft /> {t.back}
          </button>
          <button
            onClick={openAccount}
            disabled={isWorking}
            className={`${secondaryButton} disabled:opacity-40`}
          >
            {session?.isAuthenticated ? t.account : t.login}
          </button>
        </header>

        <h1 className="text-3xl font-black tracking-tight">{t.title}</h1>

        <div aria-live="polite">
          {errorCode && (
            <div className="bg-red-500/10 border border-red-500/50 text-red-200 text-sm p-4 rounded-xl">
              {t.errors[errorCode]}
            </div>
          )}
        </div>

        {phase === 'select' && (
          <label className="block cursor-pointer rounded-3xl border-2 border-dashed border-white/20 bg-nostr-surface p-12 text-center space-y-3 hover:border-nostr-primary transition focus-within:ring-4 focus-within:ring-nostr-primary/40">
            <span className="block text-xl font-bold">{t.choose}</span>
            <span className="block text-sm text-gray-400">{t.chooseHint}</span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
          </label>
        )}

        {statusText && (
          <section className="rounded-3xl bg-nostr-surface p-8 space-y-5 text-center">
            <p className="font-medium" aria-live="polite">
              {statusText}
              {(phase === 'rendering' || phase === 'uploading') &&
                progress.total > 0 && (
                  <>
                    {' '}
                    <span className="inline-block whitespace-nowrap">
                      {progress.done} / {progress.total}
                    </span>
                  </>
                )}
            </p>
            <div className="h-2 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-nostr-primary to-fuchsia-500 transition-all"
                style={{ width: `${phase === 'publishing' ? 100 : percent}%` }}
              />
            </div>
            {(phase === 'starting' || phase === 'uploading') && (
              <button
                onClick={() => {
                  operationRef.current?.abort();
                  setPhase('review');
                }}
                className={secondaryButton}
              >
                {t.cancel}
              </button>
            )}
          </section>
        )}

        {pages.length > 0 && (phase === 'review' || isWorking) && (
          <section className="space-y-3">
            <p className="text-sm text-gray-400">
              {pages.length} {t.pages}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-h-80 overflow-y-auto custom-scrollbar">
              {pages.map((page, index) => (
                <div
                  key={page.previewUrl}
                  className="relative aspect-video rounded-lg overflow-hidden bg-black/40"
                >
                  <img
                    src={page.previewUrl}
                    alt={`${index + 1}`}
                    className="w-full h-full object-contain"
                  />
                  <span className="absolute top-1 left-1 bg-black/70 text-[10px] font-bold px-1.5 py-0.5 rounded">
                    {index + 1}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {phase === 'review' && (
          <section className="space-y-5">
            <label className="block space-y-2">
              <span className="text-sm font-bold text-gray-300">
                {t.titleLabel}
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  signedRef.current = null;
                }}
                className="block w-full px-5 py-4 rounded-2xl border border-white/10 bg-black/40 text-white focus:outline-none focus:ring-4 focus:ring-nostr-primary/40"
              />
            </label>

            <div className="rounded-2xl border border-amber-400/40 bg-amber-400/10 p-5 space-y-3 text-sm">
              <p className="text-amber-100">{t.publicWarning}</p>
              <label className="flex items-center gap-3 font-bold">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="w-5 h-5"
                />
                {t.agree}
              </label>
            </div>

            <p className="text-xs text-gray-400">
              {t.signNotice.replace('{count}', String(remaining + 1))}
            </p>
            <button
              onClick={handlePublish}
              disabled={!agreed}
              className={primaryButton}
            >
              {!session?.canSign
                ? t.loginAndPublish
                : remaining < pages.length
                  ? t.resume
                  : t.publish}
            </button>
            <button
              onClick={() => {
                setPages([]);
                setErrorCode(null);
                setPhase('select');
              }}
              className={`${secondaryButton} w-full`}
            >
              {t.chooseAnother}
            </button>
          </section>
        )}

        {phase === 'done' && published && (
          <section className="rounded-3xl bg-nostr-surface p-8 space-y-6">
            <div className="space-y-1">
              <h2 className="text-2xl font-bold">{t.done}</h2>
              <p className="text-sm text-gray-400">
                {t.doneRelays
                  .replace('{accepted}', String(published.accepted))
                  .replace('{total}', String(published.total))}
              </p>
            </div>
            <div className="space-y-2">
              <label
                htmlFor="share-url"
                className="text-sm font-bold text-gray-300"
              >
                {t.shareUrl}
              </label>
              <div className="flex gap-2">
                <input
                  id="share-url"
                  readOnly
                  value={shareUrlOf(published.nevent)}
                  onFocus={(e) => e.target.select()}
                  className="min-w-0 flex-1 px-4 py-3 rounded-xl border border-white/10 bg-black/40 text-sm"
                />
                <button onClick={copyShareUrl} className={secondaryButton}>
                  {copied ? t.copied : t.copy}
                </button>
              </div>
            </div>
            <button
              onClick={() => onOpen(published.nevent)}
              className={primaryButton}
            >
              {t.open}
            </button>
          </section>
        )}

        {(phase === 'select' || phase === 'review') && (
          <section className="border-t border-white/10 pt-6 space-y-3">
            <button
              onClick={() => setSettingsOpen(!settingsOpen)}
              aria-expanded={settingsOpen}
              className="text-sm font-bold text-gray-400 hover:text-white"
            >
              {settingsOpen ? '▾' : '▸'} {t.settings}
            </button>
            {settingsOpen && (
              <p className="text-xs text-gray-400">
                {session?.canSign ? t.settingsHint : t.settingsLogin}
              </p>
            )}
          </section>
        )}

        {/* eHagaki runs in here. It stays connected while hidden, because
            removing it would stop the upload. */}
        <div
          ref={uploaderHostRef}
          inert={!(settingsOpen && session?.canSign && !isWorking)}
          style={
            settingsOpen && session?.canSign && !isWorking && phase !== 'done'
              ? { height: 600 }
              : {
                  position: 'fixed',
                  left: -10000,
                  top: 0,
                  width: 400,
                  height: 600,
                }
          }
        />
      </div>
    </main>
  );
};
