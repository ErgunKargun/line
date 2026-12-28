/** The last few words before a word that ends its sentence. */
export const leadOf = (before: string): string => `…${before.trim().split(/\s+/).slice(-4).join(' ')}`;
