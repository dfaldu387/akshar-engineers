/**
 * Accent palette shared by stat cards, role cards and quick actions. Each tone
 * maps to one set of class strings so colour decisions live in one place.
 */
export type Tone = 'purple' | 'blue' | 'teal' | 'orange' | 'pink' | 'coral' | 'yellow';

export const TONE_CLASSES: Record<Tone, { solid: string; soft: string; text: string; bar: string }> = {
  purple: { solid: 'bg-[#6C4CE6] text-white', soft: 'bg-[#6C4CE6]/10', text: 'text-[#6C4CE6]', bar: 'bg-[#6C4CE6]' },
  blue: { solid: 'bg-[#3478F6] text-white', soft: 'bg-[#3478F6]/10', text: 'text-[#3478F6]', bar: 'bg-[#3478F6]' },
  teal: { solid: 'bg-[#12B8A6] text-white', soft: 'bg-[#12B8A6]/10', text: 'text-[#0E9B8B]', bar: 'bg-[#12B8A6]' },
  orange: { solid: 'bg-[#FF9F43] text-white', soft: 'bg-[#FF9F43]/12', text: 'text-[#D9731A]', bar: 'bg-[#FF9F43]' },
  pink: { solid: 'bg-[#E85DAB] text-white', soft: 'bg-[#E85DAB]/10', text: 'text-[#C93F8C]', bar: 'bg-[#E85DAB]' },
  coral: { solid: 'bg-[#FF6B6B] text-white', soft: 'bg-[#FF6B6B]/10', text: 'text-[#E04848]', bar: 'bg-[#FF6B6B]' },
  yellow: { solid: 'bg-[#FFC857] text-slate-900', soft: 'bg-[#FFC857]/20', text: 'text-[#B98300]', bar: 'bg-[#FFC857]' },
};

/** Hex values for charts, which need raw colours rather than class names. */
export const TONE_HEX: Record<Tone, string> = {
  purple: '#6C4CE6',
  blue: '#3478F6',
  teal: '#12B8A6',
  orange: '#FF9F43',
  pink: '#E85DAB',
  coral: '#FF6B6B',
  yellow: '#FFC857',
};

/** Accent for each system role; custom roles rotate through the palette. */
export const ROLE_TONE: Record<string, Tone> = {
  'super-admin': 'purple',
  admin: 'blue',
  manager: 'teal',
  staff: 'orange',
  viewer: 'pink',
};

const ROTATION: Tone[] = ['coral', 'yellow', 'blue', 'teal', 'purple', 'pink', 'orange'];

export function roleTone(slug: string, index = 0): Tone {
  return ROLE_TONE[slug] ?? ROTATION[index % ROTATION.length]!;
}
