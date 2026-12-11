import * as Sentry from '@sentry/nextjs';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

// Better Stack Errors ingests the Sentry SDK's events (errors and traces).
// Session replay is left out: Better Stack does not document support for it.
if (dsn) {
  Sentry.init({
    dsn,
    tracesSampleRate: 1.0,
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
