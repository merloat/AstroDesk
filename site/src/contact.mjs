// Shared by settings, the local engine and the exported Astro site.
// The local part can contain URL delimiters. Encode it before building a link.
export function validContact(value) {
  if (typeof value !== 'string' || value.length > 160 || /\s/.test(value)) return false;
  const parts = value.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  const labels = domain.split('.');
  return local.length <= 64 &&
    local.split('.').every(s => /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i.test(s)) &&
    labels.length > 1 && labels.every(s => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s));
}
export function mailtoHref(value) {
  if (!validContact(value)) return '';
  const [local, domain] = value.split('@');
  return 'mailto:' + encodeURIComponent(local) + '@' + domain;
}
