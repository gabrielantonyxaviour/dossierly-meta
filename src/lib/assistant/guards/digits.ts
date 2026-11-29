/** One-to-one replacement preserves offsets into the original string. */
export function normaliseDigits(s: string): string {
  return s.replace(/[٠-٩०-९௦-௯]/g, (c) => {
    const n = c.charCodeAt(0);
    return String(n - (n >= 0x0be6 ? 0x0be6 : n >= 0x0966 ? 0x0966 : 0x0660));
  });
}
