"use client";

import { useEffect, useState } from "react";

type ReleaseCountdownProps = {
  /** ISO release moment. */
  releaseAt: string;
  className?: string;
};

function remainingParts(releaseAt: string, now: number) {
  const diff = new Date(releaseAt).getTime() - now;

  if (!Number.isFinite(diff) || diff <= 0) {
    return null;
  }

  const totalMinutes = Math.floor(diff / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  return { days, hours, minutes };
}

/**
 * Live countdown to an ebook's release moment. Renders nothing once
 * the release time has passed (the server then shows the normal
 * buy/unlock state on the next load).
 */
export function ReleaseCountdown({
  releaseAt,
  className,
}: ReleaseCountdownProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const parts = remainingParts(releaseAt, now);

  if (!parts) {
    return null;
  }

  const label =
    parts.days > 0
      ? `${parts.days} day${parts.days === 1 ? "" : "s"}, ${parts.hours} hour${parts.hours === 1 ? "" : "s"} left`
      : parts.hours > 0
        ? `${parts.hours} hour${parts.hours === 1 ? "" : "s"}, ${parts.minutes} minute${parts.minutes === 1 ? "" : "s"} left`
        : `${parts.minutes} minute${parts.minutes === 1 ? "" : "s"} left`;

  return (
    <span className={className} role="timer" aria-label={`Releases in ${label}`}>
      {label}
    </span>
  );
}
