function hexToRgb(hex: string): [number, number, number] {
  const raw = hex.replace('#', '')
  const value = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw
  const num = Number.parseInt(value, 16)
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255]
}

function rgbToHex(r: number, g: number, b: number): string {
  const part = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`
}

function mix(hex: string, target: string, amount: number): string {
  const [r1, g1, b1] = hexToRgb(hex)
  const [r2, g2, b2] = hexToRgb(target)
  return rgbToHex(r1 + (r2 - r1) * amount, g1 + (g2 - g1) * amount, b1 + (b2 - b1) * amount)
}

function channel(value: number): number {
  const c = value / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function contrastRatio(a: string, b: string): number {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  const l1 = 0.2126 * channel(ar) + 0.7152 * channel(ag) + 0.0722 * channel(ab)
  const l2 = 0.2126 * channel(br) + 0.7152 * channel(bg) + 0.0722 * channel(bb)
  const light = Math.max(l1, l2)
  const dark = Math.min(l1, l2)
  return (light + 0.05) / (dark + 0.05)
}

/** Accento di brand per settore (UI sobria, dettagli mirati). */
export const SECTOR_ACCENT_BY_SLUG: Record<string, string> = {
  'centri-estetici': '#FF4DA6',
  edilizia: '#FF7A12',
}

export function sectorAccentHex(slug: string, fallback: string): string {
  return SECTOR_ACCENT_BY_SLUG[slug] ?? fallback
}

function neutralScale(dark: boolean): Record<string, string> {
  if (dark) {
    return {
      '--gc-primary-50': '#1a1a1a',
      '--gc-primary-100': '#262626',
      '--gc-primary-200': '#3f3f3f',
      '--gc-primary-300': '#525252',
      '--gc-primary-400': '#737373',
      '--gc-primary-500': '#a3a3a3',
      '--gc-primary-600': '#f5f5f5',
      '--gc-primary-700': '#ffffff',
      '--gc-primary-800': '#e5e5e5',
      '--gc-primary-900': '#d4d4d4',
      '--gc-on-primary': '#0a0a0a',
    }
  }
  return {
    '--gc-primary-50': '#f5f5f5',
    '--gc-primary-100': '#ebebeb',
    '--gc-primary-200': '#dedede',
    '--gc-primary-300': '#d4d4d4',
    '--gc-primary-400': '#a3a3a3',
    '--gc-primary-500': '#737373',
    '--gc-primary-600': '#171717',
    '--gc-primary-700': '#0a0a0a',
    '--gc-primary-800': '#262626',
    '--gc-primary-900': '#171717',
    '--gc-on-primary': '#ffffff',
  }
}

function sectorGlow(hex: string, dark: boolean): string {
  const [r, g, b] = hexToRgb(hex)
  return `rgb(${r} ${g} ${b} / ${dark ? 0.28 : 0.16})`
}

function actionButtonColors(hex: string, dark: boolean): { bg: string; hover: string; foreground: string } {
  let bg = dark ? mix(hex, '#ffffff', 0.08) : mix(hex, '#000000', 0.1)
  if (contrastRatio(bg, '#ffffff') < 4.5) {
    bg = dark ? mix(hex, '#000000', 0.15) : mix(hex, '#000000', 0.22)
  }
  const hover = dark ? mix(bg, '#ffffff', 0.12) : mix(bg, '#000000', 0.14)
  const foreground = contrastRatio(bg, '#ffffff') >= 4.5 ? '#ffffff' : '#0a0a0a'
  return { bg, hover, foreground }
}

/** Scala neutra con tinte di settore; i pulsanti principali usano l’accento (arancio / rosa). */
export function sectorScale(hex: string, dark: boolean): Record<string, string> {
  const neutral = neutralScale(dark)
  const canvas = dark ? '#0a0a0a' : '#fafafa'
  const soft = mix(hex, canvas, dark ? 0.955 : 0.965)
  const softMid = mix(hex, canvas, dark ? 0.9 : 0.92)
  const lineTint = mix(hex, dark ? '#262626' : '#e5e5e5', dark ? 0.88 : 0.9)
  const action = actionButtonColors(hex, dark)

  return {
    ...neutral,
    '--gc-primary-50': soft,
    '--gc-primary-100': softMid,
    '--gc-primary-200': lineTint,
    '--gc-primary-600': action.bg,
    '--gc-primary-700': action.hover,
    '--gc-on-primary': action.foreground,
    '--gc-sector-color': hex,
    '--gc-sector-soft': soft,
    '--gc-glow': sectorGlow(hex, dark),
  }
}