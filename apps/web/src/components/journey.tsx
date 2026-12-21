/** Şifreli metin: her harf yerine sabit bir onaltılık rakam. Uzunluk aynı kalır, satır kırılımı oynamaz. */
export const toCipher = (s: string) =>
  Array.from(s, (c, i) => (c === " " ? " " : "0123456789abcdef"[(c.charCodeAt(0) * 31 + i * 17) % 16])).join("");
