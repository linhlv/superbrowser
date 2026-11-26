/** 1536 → '1.5 KB': 1024 base, one decimal from KB up, a trailing .0 dropped. */
export function formatBytes(n: number): string {
  if (n < 1024) return `${Math.round(n)} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(1).replace(/\.0$/, '')} ${units[i]}`;
}

/** '12.3 MB of 40 MB', or just '1.5 KB' when the total size is unknown. */
export function downloadProgressText(received: number, total: number): string {
  return total > 0 ? `${formatBytes(received)} of ${formatBytes(total)}` : formatBytes(received);
}
