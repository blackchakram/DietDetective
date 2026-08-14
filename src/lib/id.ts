/** Tiny ID helper — avoids uuid polyfill issues in RN. */
export function newId(): string {
  const bytes = Array.from({ length: 16 }, () =>
    Math.floor(Math.random() * 256)
  );
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function todayDateString(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function singularize(name: string): string {
  const n = name.trim().toLowerCase();
  if (n.endsWith('ies') && n.length > 4) return `${n.slice(0, -3)}y`;
  if (n.endsWith('oes') && n.length > 4) return n.slice(0, -2);
  if (n.endsWith('ses') || n.endsWith('xes') || n.endsWith('zes')) {
    return n.slice(0, -2);
  }
  if (n.endsWith('s') && !n.endsWith('ss') && n.length > 3) return n.slice(0, -1);
  return n;
}

export function canonicalizeIngredient(name: string): string {
  return singularize(
    name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}
