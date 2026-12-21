import type { CSSProperties } from 'react';

/** 半形字元（英數、空白、標點）約佔全形字寬的比例。 */
const NARROW_EM = 0.6;

/** 估算一段文字以全形字寬為單位的總寬度；CSS 用 `--name-em` 縮小字級讓整段放進固定寬度。 */
export function nameEm(text: string): number {
  let em = 0;
  for (const ch of text) em += ch.charCodeAt(0) < 0x2e80 ? NARROW_EM : 1;
  return Math.max(1, Math.round(em * 100) / 100);
}

export function nameFitStyle(text: string): CSSProperties {
  return { '--name-em': nameEm(text) } as CSSProperties;
}
