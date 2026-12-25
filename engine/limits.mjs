// Keep a single HTML size limit for the editor and the local worker.
export const MAX_POST_HTML = 3_000_000;

const segments = new Intl.Segmenter('zh-CN', {granularity: 'grapheme'});

// Text fields count human-readable characters. Never split a surrogate pair,
// a combining mark or an emoji sequence at a field boundary.
export function truncate(value, max) {
  if (typeof value !== 'string' || max <= 0) return '';
  const text = value.toWellFormed();
  if (text.length <= max) return text;
  let count = 0;
  for (const {index} of segments.segment(text)) {
    if (count++ === max) return text.slice(0, index);
  }
  return text;
}
