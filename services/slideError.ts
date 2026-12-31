export type SlideErrorCode =
  | 'pdfInvalid'
  | 'pdfPassword'
  | 'pdfTooLong'
  | 'renderFailed'
  | 'loginRequired'
  | 'uploaderFailed'
  | 'uploadFailed'
  | 'unsupportedImage'
  | 'signFailed'
  | 'publishFailed';

/** A failure with a message for the user in `translations.*.create.errors`. */
export class SlideError extends Error {
  constructor(
    readonly code: SlideErrorCode,
    options?: ErrorOptions
  ) {
    super(code, options);
    this.name = 'SlideError';
  }
}

export const isAbortError = (error: unknown): boolean =>
  error instanceof Error && error.name === 'AbortError';
