export function elapsed(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  return [h && h + 'h', m && m + 'm', s && s + 's'].filter(Boolean).join(' ') || '0m';
}

const dhaka = { timeZone: 'Asia/Dhaka' };
export const dayLabel = date => new Date(date).toLocaleDateString('en-GB', { ...dhaka, dateStyle: 'medium' });
export const timeLabel = date => new Date(date).toLocaleTimeString('en-GB', { ...dhaka, timeStyle: 'medium', hour12: true });
export const monthLabel = key => new Date(key + '-01').toLocaleDateString('en-GB', { ...dhaka, month: 'long', year: 'numeric' });
