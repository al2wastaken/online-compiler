/**
 * AI Chat sohbet listesi için saf yardımcılar: tarih grupları ve kısa zaman etiketi.
 */

export interface GroupableConversation {
  updated: string;
  pinned?: boolean;
}

export interface ConversationGroup<T> {
  label: string;
  items: T[];
}

function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * Sohbetleri sabitlenmişler en üstte olmak üzere tarih gruplarına ayırır:
 *   Sabitlenmiş · Bugün · Dün · Son 7 gün · Daha eski
 */
export function groupConversations<T extends GroupableConversation>(
  list: readonly T[],
  now = new Date(),
): ConversationGroup<T>[] {
  const pinned: T[] = [];
  const today: T[] = [];
  const yesterday: T[] = [];
  const week: T[] = [];
  const older: T[] = [];

  const todayStart = startOfLocalDay(now);
  const dayMs = 86_400_000;
  const yesterdayStart = todayStart - dayMs;
  const weekStart = todayStart - 7 * dayMs;

  for (const item of list) {
    if (item.pinned) {
      pinned.push(item);
      continue;
    }
    const time = Date.parse(item.updated);
    if (Number.isNaN(time) || time < weekStart) older.push(item);
    else if (time >= todayStart) today.push(item);
    else if (time >= yesterdayStart) yesterday.push(item);
    else week.push(item);
  }

  const groups: ConversationGroup<T>[] = [];
  if (pinned.length) groups.push({ label: 'Sabitlenmiş', items: pinned });
  if (today.length) groups.push({ label: 'Bugün', items: today });
  if (yesterday.length) groups.push({ label: 'Dün', items: yesterday });
  if (week.length) groups.push({ label: 'Son 7 gün', items: week });
  if (older.length) groups.push({ label: 'Daha eski', items: older });
  return groups;
}

/** Sohbet satırında gösterilen kısa zaman etiketi ("14:32", "Dün", "12 Ara"). */
export function formatShortDate(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const todayStart = startOfLocalDay(now);
  const dayMs = 86_400_000;
  const t = date.getTime();
  if (t >= todayStart) {
    return date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  }
  if (t >= todayStart - dayMs) return 'Dün';
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
  }
  return date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}
