// Shared by the native editor and the exported Astro project. Count Latin
// words/numbers together, CJK characters individually and an emoji sequence
// (including flags, skin tones and joined families) as a single unit.
export function readingStats(value) {
  const unit = /[\p{Script=Latin}\p{N}][\p{Script=Latin}\p{N}\p{M}]*(?:['’][\p{Script=Latin}\p{N}\p{M}]+)*|\p{Regional_Indicator}{1,2}|\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*)*|\p{L}/gu;
  const text = String(value ?? '');
  let count = 0;
  while (unit.test(text)) count++;
  return { count, minutes: Math.max(1, Math.ceil(count / 400)) };
}
