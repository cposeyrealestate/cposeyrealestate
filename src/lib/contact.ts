const standalone = new Set(['/ask-ai', '/blog', '/home-value', '/portfolio', '/privacy', '/terms', '/videos']);
export function contactLink(path: string) {
  return standalone.has(path.replace(/\/$/, '')) ? '/contact/' : '#contact';
}
