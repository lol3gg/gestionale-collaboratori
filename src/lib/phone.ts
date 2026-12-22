/**
 * Helper UI per tel:/WhatsApp.
 * La canonicalizzazione E.164 è solo in SQL (`normalize_phone` → `companies.phone_e164`).
 */

export function phoneDigits(value: string): string {
  return value.replace(/\D/g, '')
}

/** Preferisci phone_e164 se presente; altrimenti ricava cifre dal display. */
export function internationalDigits(phone: string, phoneE164?: string | null): string {
  const e164 = phoneE164?.trim()
  if (e164) {
    const digits = phoneDigits(e164)
    return digits.startsWith('00') ? digits.slice(2) : digits
  }
  const trimmed = phone.trim()
  if (!trimmed) return ''
  const digits = phoneDigits(trimmed)
  if (!digits) return ''
  if (trimmed.startsWith('+') || digits.startsWith('00')) {
    return digits.startsWith('00') ? digits.slice(2) : digits
  }
  if (digits.startsWith('39') && digits.length >= 10) return digits
  return `39${digits}`
}

export function telHref(phone: string, phoneE164?: string | null): string {
  const digits = internationalDigits(phone, phoneE164)
  if (!digits) return ''
  return `tel:+${digits}`
}

export function waHref(phone: string, phoneE164?: string | null): string {
  const digits = internationalDigits(phone, phoneE164)
  if (!digits) return ''
  return `https://wa.me/${digits}`
}

/** Cellulare WhatsApp in E.164, oppure null se manca o è un fisso. */
export function normalizeWhatsapp(value: string): string | null {
  let digits = phoneDigits(value)
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (digits.length === 10 && digits.startsWith('3')) digits = `39${digits}`
  if (/^393\d{9}$/.test(digits)) return `+${digits}`
  if (digits.startsWith('39')) return null
  if (/^[1-9]\d{7,14}$/.test(digits)) return `+${digits}`
  return null
}

export function waMessageHref(whatsappE164: string, message: string): string {
  const digits = phoneDigits(whatsappE164)
  if (!digits) return ''
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
}
