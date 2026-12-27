/**
 * FNV-1a over a list of tokens, in the order given (the caller sorts what must be order-free). The cache keys of
 * Rendimenti are made of these: not a security hash, only a short name for «these values».
 */
export function hashTokens(tokens: string[]): string {
  let hash = 0x811c9dc5; // FNV offset basis
  for (const token of tokens) {
    for (let i = 0; i < token.length; i++) {
      hash ^= token.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193); // FNV prime
    }
  }
  return (hash >>> 0).toString(36);
}
