"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="empty" role="alert">
      <p>Could not load this page. Please try again.</p>
      <button onClick={reset}>Try again</button>
    </div>
  );
}
