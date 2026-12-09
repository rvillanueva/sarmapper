import * as Sentry from '@sentry/nextjs';

export async function register() {
  const dsn = process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) {
    console.warn('SENTRY_DSN is not defined. Sentry is not running.');
    return;
  }
  // SDK defaults collect request headers, cookies and user info (see `dataCollection`).
  Sentry.init({
    dsn,
    tracesSampleRate: 1.0,
  });
}

export const onRequestError = Sentry.captureRequestError;
