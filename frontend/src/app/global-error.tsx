'use client';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <main
          id="main-content"
          style={{
            fontFamily: 'system-ui, sans-serif',
            maxWidth: '36rem',
            margin: '0 auto',
            padding: '4rem 1.5rem',
          }}
        >
          <h1 style={{ fontSize: '1.5rem', marginBottom: '0.75rem' }}>
            Something went wrong
          </h1>
          <p style={{ marginBottom: '1.5rem', color: '#52525b' }}>
            The store could not be loaded. Please try again.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              borderRadius: '0.5rem',
              border: '1px solid #d4d4d8',
              background: '#ffffff',
              padding: '0.5rem 1rem',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
