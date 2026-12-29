// RC2 prefixed site-relative links with https://. Only recover the exact
// article links stored in its sanitised HTML. Leave plain text untouched.
export function restoreLegacyLinks(source) {
  if (!source.includes('https:///posts/')) return source;
  return source.replace(/(<a\b[^>]*?\shref=")https:\/\/\/(?=posts\/[a-z0-9-]+\/?(?:[?#"]))/g,'$1/');
}

// Only the explicit URL field accepts a bare domain. In HTML, "guide.md"
// denotes a relative file, even though .md is also an internet domain.
export function normalizeStoredLink(value) {
  return normalizeLink(value, false);
}
export function normalizeLink(value, allowDomain = true) {
  if (typeof value !== 'string') return '';
  const link = value.trim();
  if (!link || /[\\\u0000-\u001f\u007f]/.test(link)) return '';
  try {
    if (link.startsWith('#')) return link.length>1 ? new URL(link,'https://astrodesk.invalid/').hash : '';
    if (/^tel:/i.test(link)) {
      const number=link.slice(4).replace(/[ ().-]/g,'');
      return /^\+?\d{1,20}$/.test(number) ? 'tel:'+number : '';
    }
    if (link.startsWith('/')) {
      if (link.startsWith('//')) return '';
      const url = new URL(link, 'https://astrodesk.invalid/');
      if (url.origin !== 'https://astrodesk.invalid' || url.pathname.startsWith('//')) return '';
      return url.pathname + url.search + url.hash;
    }
    if (/^mailto:/i.test(link)) {
      const url = new URL(link);
      return /^[^\s/@]+@[^\s/@]+$/.test(url.pathname) ? url.href : '';
    }
    const explicit = /^https?:\/\/[^/]/i.test(link);
    if (!explicit && !allowDomain) return '';
    if (!explicit && /^[a-z][\w+.-]*:/i.test(link) && !/^[^/:]+:\d+(?:[/?#]|$)/.test(link)) return '';
    const url = new URL(explicit ? link : 'https://' + link);
    // A relative path such as ../posts/x is not a protocol-free domain.
    // Validate after URL canonicalisation, including escaped dots.
    if (!url.hostname || url.hostname.startsWith('.') || url.username || url.password) return '';
    if (!explicit && !url.hostname.includes('.') && url.hostname !== 'localhost' && !url.hostname.startsWith('[')) return '';
    return url.href;
  } catch {
    return '';
  }
}
