import type { AllowEntry } from './layoutAssertions';

/**
 * Lines of visible copy that may name a device at >= 1024 px (ui-layout-lint.spec.ts, check "copy by viewport").
 * Every entry needs a reason: the feature is truly phone-only, or the word is not about a device. The default is no
 * entry: say "device" / "dispositivo" (docs/practices/ui-layout-review.md, rule 7). `match` is tested against one line of text.
 */
export const DEVICE_WORD_ALLOWLIST: AllowEntry[] = [];
