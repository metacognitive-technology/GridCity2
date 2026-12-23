import { useEffect, useState } from 'react';

const HOUR_MS = 60 * 60 * 1000;

/** Whole hours since the task was created. A task under one hour old is 0. */
export function taskAgeHours(createdAt: number, now = Date.now()): number {
  if (!Number.isFinite(createdAt)) return 0;
  return Math.max(0, Math.floor((now - createdAt) / HOUR_MS));
}

export function formatTaskCreated(createdAt: number, now = Date.now()): string {
  const when = new Date(createdAt).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const hours = taskAgeHours(createdAt, now);
  return `Created ${when} · ${hours} ${hours === 1 ? 'hour' : 'hours'} old`;
}

/** Ticks once a minute so an open list picks up the next hour. */
export function useTaskClock(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function TaskCreated({
  createdAt,
  now,
  className,
}: {
  createdAt: number;
  now: number;
  className?: string;
}) {
  const hours = taskAgeHours(createdAt, now);
  return (
    <div
      data-testid="task-created"
      data-age-hours={hours}
      className={className ?? 'text-[11px] text-slate-400'}
    >
      {formatTaskCreated(createdAt, now)}
    </div>
  );
}
