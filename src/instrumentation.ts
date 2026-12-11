import * as Sentry from '@sentry/nextjs';

export async function register() {
  const dsn = process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) {
    console.warn('SENTRY_DSN is not defined. Error reporting to Better Stack is off.');
    return;
  }
  // Better Stack Errors ingests the Sentry SDK's events, so the DSN is the one
  // from Better Stack (Errors -> Applications -> Ingest).
  // SDK defaults collect request headers, cookies and user info (see `dataCollection`).
  Sentry.init({
    dsn,
    tracesSampleRate: 1.0,
  });
}

export const onRequestError = Sentry.captureRequestError;
