export type ValidationOutcome = {
  ok: boolean
  normalized?: string
  error?: string
  warning?: string
}

export const STRICT_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/

export function sanitizeText(raw: string): string {
  return (raw || '').trim().replace(/\s+/g, ' ')
}

export function validatePersonName(
  raw: string,
  opts: { label?: string; required?: boolean; allowTitlePrefix?: boolean } = {},
): ValidationOutcome {
  const label = opts.label || 'Name'
  const required = opts.required ?? true
  const clean = sanitizeText(raw)

  if (!clean) {
    return required ? { ok: false, error: `${label} is required.` } : { ok: true, normalized: '' }
  }
  if (/^[\d\s.\-']+$/.test(clean)) {
    return { ok: false, error: `${label} cannot contain only numbers.` }
  }
  if (!/\p{L}/u.test(clean)) {
    return { ok: false, error: `${label} cannot contain only special characters.` }
  }
  if (/\d/.test(clean)) {
    return { ok: false, error: `${label} cannot contain numbers.` }
  }
  const pattern = opts.allowTitlePrefix
    ? /^[\p{L}\p{M}][\p{L}\p{M}\s'.\-]{1,119}$/u
    : /^[\p{L}\p{M}][\p{L}\p{M}\s'\-\.]{1,119}$/u
  if (!pattern.test(clean)) {
    return { ok: false, error: `${label} may contain letters, spaces, hyphens, and apostrophes only.` }
  }
  if (clean.length < 2) {
    return { ok: false, error: `${label} must be at least 2 characters.` }
  }
  if (clean.length > 120) {
    return { ok: false, error: `${label} must be under 120 characters.` }
  }
  return { ok: true, normalized: clean }
}

export function validateEmail(raw: string, opts: { required?: boolean } = {}): ValidationOutcome {
  const required = opts.required ?? true
  const clean = (raw || '').trim().toLowerCase()
  if (!clean) {
    return required ? { ok: false, error: 'Email address is required.' } : { ok: true, normalized: '' }
  }
  if (!STRICT_EMAIL_RE.test(clean) || clean.length > 160) {
    return { ok: false, error: 'Enter a complete email address (e.g. name@example.com).' }
  }
  return { ok: true, normalized: clean }
}

export function validatePhoneNumber(
  raw: string,
  opts: { required?: boolean; allowInternational?: boolean; label?: string } = {},
): ValidationOutcome {
  const required = opts.required ?? true
  const allowIntl = opts.allowInternational ?? true
  const label = opts.label || 'Mobile number'
  const trimmed = (raw || '').trim()

  if (!trimmed) {
    return required ? { ok: false, error: `${label} is required.` } : { ok: true, normalized: '' }
  }
  if (/[A-Za-z]/.test(trimmed)) {
    return { ok: false, error: `${label} cannot contain letters.` }
  }

  const compact = trimmed.replace(/[\s\-().]/g, '')
  // Check Indian format (+91XXXXXXXXXX, 91XXXXXXXXXX, 0XXXXXXXXXX, XXXXXXXXXX)
  let indianDigits = compact.startsWith('+') ? compact.slice(1) : compact
  if (indianDigits.startsWith('91') && indianDigits.length === 12) {
    indianDigits = indianDigits.slice(2)
  } else if (indianDigits.startsWith('0') && indianDigits.length === 11) {
    indianDigits = indianDigits.slice(1)
  }

  if (/^\d{10}$/.test(indianDigits)) {
    if (!/^[6-9]\d{9}$/.test(indianDigits) || /^(\d)\1{9}$/.test(indianDigits)) {
      return { ok: false, error: `Enter a valid 10-digit Indian ${label.toLowerCase()} starting with 6–9.` }
    }
    return { ok: true, normalized: `+91${indianDigits}` }
  }

  if (allowIntl && compact.startsWith('+')) {
    if (/^\+[1-9]\d{6,14}$/.test(compact) && !compact.startsWith('+91')) {
      return { ok: true, normalized: compact }
    }
  }

  return {
    ok: false,
    error: allowIntl
      ? `Enter a valid 10-digit Indian number or international number with country code (e.g. +919876543210).`
      : `Enter a valid 10-digit Indian mobile number starting with 6–9.`,
  }
}

export function validatePassword(raw: string): ValidationOutcome {
  if (!raw) return { ok: false, error: 'Password is required.' }
  if (raw.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long.' }
  }
  if (raw.length > 128) {
    return { ok: false, error: 'Password cannot exceed 128 characters.' }
  }
  if (!/[A-Za-z]/.test(raw) || !/\d/.test(raw)) {
    return { ok: false, error: 'Password must include at least one letter and one number.' }
  }
  return { ok: true }
}

export function parseCalendarDate(dateStr: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim())
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null
  }
  return dt
}

export function validateDobAndAge(dobRaw?: string, ageRaw?: string): {
  ok: boolean
  dobError?: string
  ageError?: string
} {
  const dob = (dobRaw || '').trim()
  const ageStr = (ageRaw || '').trim()

  let calcAge: number | null = null
  if (dob) {
    const dt = parseCalendarDate(dob)
    if (!dt) {
      return { ok: false, dobError: 'Enter a valid calendar Date of Birth (YYYY-MM-DD).' }
    }
    const now = new Date()
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    if (dt.getTime() > todayUtc) {
      return { ok: false, dobError: 'Date of Birth cannot be in the future.' }
    }
    let years = now.getUTCFullYear() - dt.getUTCFullYear()
    const mDiff = now.getUTCMonth() - dt.getUTCMonth()
    if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < dt.getUTCDate())) {
      years -= 1
    }
    if (years < 1 || years > 120) {
      return { ok: false, dobError: 'Date of Birth must correspond to an age between 1 and 120 years.' }
    }
    calcAge = years
  }

  let ageNum: number | null = null
  if (ageStr) {
    if (!/^\d+$/.test(ageStr)) {
      return { ok: false, ageError: 'Age must be a whole number between 1 and 120.' }
    }
    ageNum = Number(ageStr)
    if (ageNum < 1 || ageNum > 120) {
      return { ok: false, ageError: 'Enter an age between 1 and 120.' }
    }
  }

  if (calcAge !== null && ageNum !== null && Math.abs(calcAge - ageNum) > 1) {
    return {
      ok: false,
      ageError: `Age (${ageNum}) does not match Date of Birth (calculated ${calcAge} yrs).`,
    }
  }

  return { ok: true }
}

export function validatePinCode(raw: string, required = false): ValidationOutcome {
  const clean = (raw || '').trim()
  if (!clean) {
    return required ? { ok: false, error: 'PIN code is required.' } : { ok: true, normalized: '' }
  }
  if (!/^[1-9]\d{5}$/.test(clean)) {
    return { ok: false, error: 'Enter a valid 6-digit Indian PIN code (cannot start with 0).' }
  }
  return { ok: true, normalized: clean }
}

export function validateAddress(raw: string, required = false): ValidationOutcome {
  const clean = sanitizeText(raw)
  if (!clean) {
    return required ? { ok: false, error: 'Address is required.' } : { ok: true, normalized: '' }
  }
  if (clean.length < 4 || !/\p{L}/u.test(clean)) {
    return { ok: false, error: 'Enter a valid address or city/area name (at least 4 characters with letters).' }
  }
  return { ok: true, normalized: clean }
}

export function validateMedicalRegNo(raw: string): ValidationOutcome {
  const clean = sanitizeText(raw).toUpperCase()
  if (!clean) return { ok: false, error: 'Medical Council Registration Number is required.' }
  if (clean.length < 4 || clean.length > 40) {
    return { ok: false, error: 'Registration number must be 4–40 characters.' }
  }
  if (!/^[A-Z0-9][A-Z0-9\-\/. ]{2,38}[A-Z0-9]$/.test(clean) || /^(\d)\1+$/.test(clean.replace(/\D/g, '') || '00')) {
    return { ok: false, error: 'Enter a valid registration number (e.g. MH-MMC-48219).' }
  }
  return { ok: true, normalized: clean }
}

export type HealthMetricKind =
  | 'height'
  | 'weight'
  | 'bloodPressure'
  | 'bloodSugar'
  | 'heartRate'
  | 'pulseRate'
  | 'bodyTemperature'
  | 'oxygenSaturation'

export function validateHealthMetric(kind: HealthMetricKind, raw: string): ValidationOutcome {
  const clean = (raw || '').trim()
  if (!clean || clean === 'unknown' || clean === 'later') {
    return { ok: true, normalized: clean }
  }

  if (kind === 'height') {
    const n = Number(clean)
    if (!Number.isFinite(n) || n < 40 || n > 250) {
      return { ok: false, error: 'Height must be between 40 and 250 cm.' }
    }
    const warning = n < 100 || n > 220 ? 'Height looks unusual for an adult — please confirm before saving.' : undefined
    return { ok: true, normalized: clean, warning }
  }

  if (kind === 'weight') {
    const n = Number(clean)
    if (!Number.isFinite(n) || n < 2 || n > 300) {
      return { ok: false, error: 'Weight must be between 2 and 300 kg.' }
    }
    const warning = n < 20 || n > 180 ? 'Weight is outside common adult range — please confirm.' : undefined
    return { ok: true, normalized: clean, warning }
  }

  if (kind === 'bloodPressure') {
    const m = /^(\d{2,3})\s*\/\s*(\d{2,3})$/.exec(clean)
    if (!m) {
      return { ok: false, error: 'Enter blood pressure in Systolic/Diastolic format (e.g. 120/80).' }
    }
    const sys = Number(m[1])
    const dia = Number(m[2])
    if (sys < 50 || sys > 260 || dia < 30 || dia > 160 || sys <= dia) {
      return { ok: false, error: 'Blood pressure must have systolic 50–260, diastolic 30–160, and systolic > diastolic.' }
    }
    const warning =
      sys >= 140 || sys < 90 || dia >= 90 || dia < 60
        ? `Reading ${sys}/${dia} mmHg is outside normal resting range — please confirm and consider medical guidance.`
        : undefined
    return { ok: true, normalized: clean, warning }
  }

  if (kind === 'bloodSugar') {
    const numPart = Number(clean.replace(/\s*(mg\/dl|mmol\/l)\s*$/i, ''))
    if (!Number.isFinite(numPart) || numPart < 20 || numPart > 900) {
      return { ok: false, error: 'Blood glucose must be between 20 and 900 mg/dL.' }
    }
    const warning =
      numPart < 65 || numPart > 250
        ? `Blood glucose (${numPart} mg/dL) is significantly outside usual range — please confirm.`
        : undefined
    return { ok: true, normalized: clean, warning }
  }

  if (kind === 'heartRate' || kind === 'pulseRate') {
    const n = Number(clean)
    if (!Number.isFinite(n) || n < 25 || n > 240) {
      return { ok: false, error: `${kind === 'heartRate' ? 'Heart' : 'Pulse'} rate must be between 25 and 240 bpm.` }
    }
    const warning =
      n < 45 || n > 120
        ? `${kind === 'heartRate' ? 'Heart' : 'Pulse'} rate (${n} bpm) is outside typical resting range — please confirm.`
        : undefined
    return { ok: true, normalized: clean, warning }
  }

  if (kind === 'bodyTemperature') {
    const n = Number(clean)
    if (!Number.isFinite(n) || !((n >= 32 && n <= 43) || (n >= 90 && n <= 110))) {
      return { ok: false, error: 'Enter a valid temperature (90–110 °F or 32–43 °C).' }
    }
    const warning =
      (n <= 43 && (n > 38 || n < 35.5)) || (n >= 90 && (n > 100.4 || n < 96))
        ? `Body temperature (${clean}) indicates possible fever/hypothermia — please confirm.`
        : undefined
    return { ok: true, normalized: clean, warning }
  }

  if (kind === 'oxygenSaturation') {
    const n = Number(clean)
    if (!Number.isFinite(n) || n < 50 || n > 100) {
      return { ok: false, error: 'SpO2 oxygen saturation must be between 50% and 100%.' }
    }
    const warning = n < 92 ? `SpO2 ${n}% is low — please confirm and seek medical advice promptly.` : undefined
    return { ok: true, normalized: clean, warning }
  }

  return { ok: true, normalized: clean }
}

export function validateAppointmentDateTime(dateStr: string, timeStr: string): ValidationOutcome {
  const dt = parseCalendarDate(dateStr)
  if (!dt) return { ok: false, error: 'Choose a valid appointment date.' }

  const tm = /^(\d{2}):(\d{2})$/.exec((timeStr || '').trim())
  if (!tm || Number(tm[1]) > 23 || Number(tm[2]) > 59) {
    return { ok: false, error: 'Choose a valid appointment time (HH:MM).' }
  }

  const now = new Date()
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  if (dt.getTime() < todayUtc) {
    return { ok: false, error: 'Appointment date cannot be in the past.' }
  }
  return { ok: true }
}

export function validateLatLng(lat: number, lng: number): ValidationOutcome {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { ok: false, error: 'Invalid GPS coordinates received.' }
  }
  if (lat === 0 && lng === 0) {
    return { ok: false, error: 'Device returned placeholder (0, 0) coordinates. Please enable GPS or search manually.' }
  }
  return { ok: true }
}
