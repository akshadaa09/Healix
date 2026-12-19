function toPdfSafeText(raw: unknown): string {
  const str = String(raw ?? '')
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u00B0/g, ' deg ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return str || '-'
}

function escapePdfString(text: string): string {
  return toPdfSafeText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
}

function wrapText(text: string, maxChars = 88): string[] {
  const clean = toPdfSafeText(text)
  if (!clean) return ['-']
  if (clean.length <= maxChars) return [clean]

  const words = clean.split(' ')
  const lines: string[] = []
  let current = ''
  for (const w of words) {
    if (!current) {
      if (w.length <= maxChars) {
        current = w
      } else {
        for (let i = 0; i < w.length; i += maxChars) {
          lines.push(w.slice(i, i + maxChars))
        }
      }
    } else if (`${current} ${w}`.length <= maxChars) {
      current = `${current} ${w}`
    } else {
      lines.push(current)
      if (w.length <= maxChars) {
        current = w
      } else {
        for (let i = 0; i < w.length; i += maxChars) {
          const piece = w.slice(i, i + maxChars)
          if (i + maxChars >= w.length) current = piece
          else lines.push(piece)
        }
      }
    }
  }
  if (current) lines.push(current)
  return lines.length ? lines : ['-']
}

interface PdfLine {
  kind: 'section' | 'subheading' | 'bullet' | 'body' | 'kv'
  text: string
  label?: string
}

function renderLinesToPdfBuffer(options: {
  docTitle: string
  subtitle: string
  generatedAt: string
  lines: PdfLine[]
  footerNote?: string
}): Buffer {
  // A4 Portrait in PDF points: 595 x 842
  const pageWidth = 595
  const pageHeight = 842
  const marginX = 46
  const contentWidth = pageWidth - marginX * 2
  const bottomMargin = 54

  const pages: string[][] = []
  let currentOps: string[] = []
  let cursorY = 742

  const pushHeader = (isFirstPage: boolean) => {
    const ops: string[] = []
    if (isFirstPage) {
      // Forest green banner (#254C3B -> rgb 0.145, 0.298, 0.231)
      ops.push('q')
      ops.push('0.145 0.298 0.231 rg')
      ops.push(`0 ${pageHeight - 76} ${pageWidth} 76 re f`)
      ops.push('Q')
      ops.push('BT')
      ops.push('0.98 0.976 0.965 rg')
      ops.push('/F2 18 Tf')
      ops.push(`1 0 0 1 ${marginX} ${pageHeight - 36} Tm`)
      ops.push(`(${escapePdfString(options.docTitle)}) Tj`)
      ops.push('/F1 9.5 Tf')
      ops.push(`1 0 0 1 ${marginX} ${pageHeight - 55} Tm`)
      ops.push(`(${escapePdfString(options.subtitle)}) Tj`)
      ops.push('ET')

      // Subtle ivory metadata strip
      ops.push('q')
      ops.push('0.945 0.937 0.914 rg')
      ops.push(`0 ${pageHeight - 98} ${pageWidth} 22 re f`)
      ops.push('Q')
      ops.push('BT')
      ops.push('0.373 0.420 0.392 rg')
      ops.push('/F1 8.5 Tf')
      ops.push(`1 0 0 1 ${marginX} ${pageHeight - 91} Tm`)
      ops.push(`(${escapePdfString(`Generated: ${options.generatedAt} | Private Patient Record - Non-Diagnostic`)}) Tj`)
      ops.push('ET')
      cursorY = pageHeight - 122
    } else {
      ops.push('BT')
      ops.push('0.145 0.298 0.231 rg')
      ops.push('/F2 10 Tf')
      ops.push(`1 0 0 1 ${marginX} ${pageHeight - 34} Tm`)
      ops.push(`(${escapePdfString(`${options.docTitle} (continued)`)}) Tj`)
      ops.push('ET')
      ops.push('q')
      ops.push('0.85 0.85 0.82 RG 0.6 w')
      ops.push(`${marginX} ${pageHeight - 42} m ${pageWidth - marginX} ${pageHeight - 42} l S`)
      ops.push('Q')
      cursorY = pageHeight - 66
    }
    return ops
  }

  currentOps = pushHeader(true)

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < bottomMargin) {
      pages.push(currentOps)
      currentOps = pushHeader(false)
    }
  }

  for (const item of options.lines) {
    if (item.kind === 'section') {
      ensureSpace(36)
      cursorY -= 8
      currentOps.push('q')
      currentOps.push('0.863 0.910 0.875 rg')
      currentOps.push(`${marginX} ${cursorY - 5} ${contentWidth} 19 re f`)
      currentOps.push('Q')
      currentOps.push('BT')
      currentOps.push('0.145 0.298 0.231 rg')
      currentOps.push('/F2 10.5 Tf')
      currentOps.push(`1 0 0 1 ${marginX + 7} ${cursorY} Tm`)
      currentOps.push(`(${escapePdfString(item.text.toUpperCase())}) Tj`)
      currentOps.push('ET')
      cursorY -= 20
      continue
    }

    if (item.kind === 'subheading') {
      const wrapped = wrapText(item.text, 84)
      ensureSpace(wrapped.length * 14 + 6)
      cursorY -= 3
      for (const ln of wrapped) {
        currentOps.push('BT 0.122 0.165 0.141 rg /F2 10 Tf')
        currentOps.push(`1 0 0 1 ${marginX} ${cursorY} Tm`)
        currentOps.push(`(${escapePdfString(ln)}) Tj ET`)
        cursorY -= 14
      }
      continue
    }

    if (item.kind === 'kv') {
      const label = toPdfSafeText(item.label || '')
      const full = label ? `${label}: ${toPdfSafeText(item.text)}` : toPdfSafeText(item.text)
      const wrapped = wrapText(full, 88)
      ensureSpace(wrapped.length * 13 + 2)
      for (let idx = 0; idx < wrapped.length; idx += 1) {
        const lineText = wrapped[idx]
        if (idx === 0 && label && lineText.startsWith(`${label}:`)) {
          const rest = lineText.slice(label.length + 1)
          currentOps.push('BT 0.145 0.298 0.231 rg /F2 9.5 Tf')
          currentOps.push(`1 0 0 1 ${marginX + 4} ${cursorY} Tm`)
          currentOps.push(`(${escapePdfString(`${label}:`)}) Tj`)
          currentOps.push('0.18 0.20 0.19 rg /F1 9.5 Tf')
          currentOps.push(`(${escapePdfString(rest)}) Tj ET`)
        } else {
          currentOps.push('BT 0.18 0.20 0.19 rg /F1 9.5 Tf')
          currentOps.push(`1 0 0 1 ${marginX + 12} ${cursorY} Tm`)
          currentOps.push(`(${escapePdfString(lineText)}) Tj ET`)
        }
        cursorY -= 13
      }
      continue
    }

    if (item.kind === 'bullet') {
      const wrapped = wrapText(item.text, 84)
      ensureSpace(wrapped.length * 13 + 2)
      for (let idx = 0; idx < wrapped.length; idx += 1) {
        const prefix = idx === 0 ? '* ' : '  '
        currentOps.push('BT 0.18 0.20 0.19 rg /F1 9.5 Tf')
        currentOps.push(`1 0 0 1 ${marginX + 8} ${cursorY} Tm`)
        currentOps.push(`(${escapePdfString(`${prefix}${wrapped[idx]}`)}) Tj ET`)
        cursorY -= 13
      }
      continue
    }

    const wrapped = wrapText(item.text, 90)
    ensureSpace(wrapped.length * 13 + 3)
    for (const ln of wrapped) {
      currentOps.push('BT 0.25 0.28 0.26 rg /F1 9.5 Tf')
      currentOps.push(`1 0 0 1 ${marginX} ${cursorY} Tm`)
      currentOps.push(`(${escapePdfString(ln)}) Tj ET`)
      cursorY -= 13
    }
    cursorY -= 2
  }

  pages.push(currentOps)

  const totalPages = pages.length
  const pageContents = pages.map((ops, idx) => {
    const footer = [
      'q 0.85 0.85 0.82 RG 0.5 w',
      `${marginX} 36 m ${pageWidth - marginX} 36 l S Q`,
      'BT 0.42 0.46 0.44 rg /F1 8 Tf',
      `1 0 0 1 ${marginX} 24 Tm`,
      `(${escapePdfString(options.footerNote || 'HEALIX Educational Health Record - Share with a qualified clinician for medical interpretation.')}) Tj`,
      `1 0 0 1 ${pageWidth - marginX - 54} 24 Tm`,
      `(${escapePdfString(`Page ${idx + 1} of ${totalPages}`)}) Tj ET`,
    ]
    return [...ops, ...footer].join('\n')
  })

  // Assemble valid PDF 1.4 objects
  // 1: Catalog, 2: Pages, 3: Font F1 (Helvetica), 4: Font F2 (Helvetica-Bold)
  // Per page i: 5 + i*2 = Page object, 6 + i*2 = Content stream object
  const objects: string[] = []
  const pageObjIds = pageContents.map((_, idx) => 5 + idx * 2)

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objects[2] = `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'

  pageContents.forEach((streamText, idx) => {
    const pageId = 5 + idx * 2
    const contentId = pageId + 1
    const len = Buffer.byteLength(streamText, 'latin1')
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`
    objects[contentId] = `<< /Length ${len} >>\nstream\n${streamText}\nendstream`
  })

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(pdf, 'latin1')
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`
  }

  const xrefOffset = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objects.length}\n`
  pdf += '0000000000 65535 f \n'
  for (let id = 1; id < objects.length; id += 1) {
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  return Buffer.from(pdf, 'latin1')
}

export function buildPatientHealthReportPdf(input: {
  exportedAt: string
  account: { id: string; name?: string; email?: string; phoneNumber?: string }
  profile: Record<string, unknown> | null
  readings: Array<Record<string, unknown>>
  medicines: Array<Record<string, unknown>>
  prescriptions: Array<Record<string, unknown>>
  appointments: Array<Record<string, unknown>>
  symptoms: Array<Record<string, unknown>>
  waters: Array<Record<string, unknown>>
  sleeps: Array<Record<string, unknown>>
  activities: Array<Record<string, unknown>>
  meals: Array<Record<string, unknown>>
  dietPlans: Array<Record<string, unknown>>
  progress?: { points?: Array<{ points?: number }>; currentStreak?: number } | null
}): Buffer {
  const p = (input.profile || {}) as Record<string, unknown>
  const str = (v: unknown, fallback = 'Not recorded') => {
    const s = String(v ?? '').trim()
    return !s || s === 'unknown' || s === 'later' ? fallback : s
  }
  const fmtDate = (d: unknown) => {
    if (!d) return '-'
    const dt = new Date(String(d))
    return Number.isNaN(dt.getTime()) ? String(d) : dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  }

  const lines: PdfLine[] = []

  lines.push({ kind: 'section', text: '1. Patient Profile & Emergency Contact' })
  lines.push({ kind: 'kv', label: 'Full Name', text: str(p.fullName || input.account.name) })
  lines.push({ kind: 'kv', label: 'Email', text: str(p.email || input.account.email) })
  lines.push({ kind: 'kv', label: 'Mobile Phone', text: str(p.phone || input.account.phoneNumber) })
  lines.push({
    kind: 'kv',
    label: 'Age / DOB / Gender',
    text: `${str(p.age)} yrs | DOB: ${str(p.dob)} | Gender: ${str(p.gender)}`,
  })
  lines.push({
    kind: 'kv',
    label: 'Location / PIN',
    text: `${str(p.location)}${p.pinCode ? ` (PIN ${p.pinCode})` : ''}`,
  })
  lines.push({
    kind: 'kv',
    label: 'Emergency Contact (ICE)',
    text: `${str(p.emergencyContactName)} (${str(p.emergencyContactRelation, 'Relation N/A')}) - ${str(p.emergencyContactPhone)}`,
  })

  lines.push({ kind: 'section', text: '2. Vitals & Clinical Baseline' })
  lines.push({
    kind: 'kv',
    label: 'Blood Group & Body Metrics',
    text: `Blood Group: ${str(p.bloodGroup)} | Height: ${str(p.height)} cm | Weight: ${str(p.weight)} kg`,
  })
  lines.push({
    kind: 'kv',
    label: 'Recorded Vitals',
    text: `BP: ${str(p.bloodPressure)} | Sugar: ${str(p.bloodSugar)} | HR: ${str(p.heartRate)} bpm | Pulse: ${str(p.pulseRate)} bpm | SpO2: ${str(p.oxygenSaturation)}% | Temp: ${str(p.bodyTemperature)}`,
  })
  lines.push({ kind: 'kv', label: 'Existing Conditions', text: str(p.conditions, 'None recorded') })
  lines.push({ kind: 'kv', label: 'Known Allergies', text: str(p.allergies, 'None recorded') })
  lines.push({ kind: 'kv', label: 'Dietary Preference', text: `${str(p.food)} | Restrictions: ${str(p.dietaryRestrictions, 'None')}` })

  if (input.readings.length > 0) {
    lines.push({ kind: 'subheading', text: `Latest Health Readings (${input.readings.length} total):` })
    for (const r of input.readings.slice(0, 10)) {
      lines.push({
        kind: 'bullet',
        text: `${fmtDate(r.measuredAt)} - ${str(r.label || r.type)}: ${str(r.value)} ${str(r.unit, '')}${r.notes ? ` (${r.notes})` : ''}`,
      })
    }
  }

  lines.push({ kind: 'section', text: `3. Active Medicines & Schedule (${input.medicines.length})` })
  if (input.medicines.length === 0) {
    lines.push({ kind: 'body', text: 'No medicines logged.' })
  } else {
    for (const m of input.medicines.slice(0, 20)) {
      const times = Array.isArray(m.times) ? m.times.join(', ') : ''
      const rem = m.remainingDoses !== undefined && m.remainingDoses !== null ? ` | Remaining doses: ${m.remainingDoses}` : ''
      lines.push({
        kind: 'bullet',
        text: `${str(m.name)} (${str(m.dosage)}) - ${str(m.frequency)}${times ? ` at ${times}` : ''}${rem}`,
      })
    }
  }

  lines.push({ kind: 'section', text: `4. Symptom Awareness History (${input.symptoms.length})` })
  if (input.symptoms.length === 0) {
    lines.push({ kind: 'body', text: 'No symptom assessments recorded.' })
  } else {
    for (const s of input.symptoms.slice(0, 10)) {
      const regions = Array.isArray(s.regions) ? s.regions.join(', ') : ''
      const syms = Array.isArray(s.symptoms) ? s.symptoms.join(', ') : ''
      const rep = (s.report || {}) as { summary?: string; urgencyLevel?: string }
      lines.push({
        kind: 'bullet',
        text: `${fmtDate(s.createdAt)} | Regions: ${str(regions)} | Symptoms: ${str(syms)} | Severity: ${str(s.severity)} | Urgency: ${str(rep.urgencyLevel)}`,
      })
      if (rep.summary) {
        lines.push({ kind: 'body', text: `Summary: ${rep.summary}` })
      }
    }
  }

  lines.push({ kind: 'section', text: '5. Wellness, Diet & Lifestyle Summary' })
  const totalPts = Array.isArray(input.progress?.points)
    ? input.progress!.points!.reduce((acc, x) => acc + Number(x.points || 0), 0)
    : 0
  lines.push({
    kind: 'kv',
    label: 'Wellness Points',
    text: `${totalPts} XP | Hydrations logs: ${input.waters.length} | Sleep logs: ${input.sleeps.length} | Activity logs: ${input.activities.length} | Logged meals: ${input.meals.length}`,
  })
  if (input.waters.length > 0) {
    const recentWater = input.waters.slice(-5).map((w) => `${str(w.date)}: ${str(w.glasses)}/${str(w.goal, '8')} glasses`).join(' | ')
    lines.push({ kind: 'kv', label: 'Recent Hydration', text: recentWater })
  }
  if (input.sleeps.length > 0) {
    const recentSleep = input.sleeps.slice(-5).map((sl) => `${str(sl.date)}: ${str(sl.hours)} hrs`).join(' | ')
    lines.push({ kind: 'kv', label: 'Recent Sleep', text: recentSleep })
  }
  if (input.dietPlans.length > 0) {
    const latestPlan = input.dietPlans[0] as { goalFocus?: string; notes?: string; createdAt?: unknown }
    lines.push({
      kind: 'kv',
      label: 'Latest AI Diet Plan',
      text: `${fmtDate(latestPlan.createdAt)} - ${str(latestPlan.goalFocus || latestPlan.notes, 'Personalized AI meal plan')}`,
    })
  }

  lines.push({ kind: 'section', text: `6. Medical Reports & Prescriptions (${input.prescriptions.length})` })
  if (input.prescriptions.length === 0) {
    lines.push({ kind: 'body', text: 'No prescriptions or medical reports uploaded.' })
  } else {
    for (const rx of input.prescriptions.slice(0, 15)) {
      lines.push({
        kind: 'bullet',
        text: `${fmtDate(rx.createdAt)} - ${str(rx.originalName)} (${str(rx.category)}, status: ${str(rx.scanStatus, 'saved')})${rx.doctorName ? ` | Dr. ${rx.doctorName}` : ''}`,
      })
    }
  }

  lines.push({ kind: 'section', text: `7. Appointments (${input.appointments.length})` })
  if (input.appointments.length === 0) {
    lines.push({ kind: 'body', text: 'No appointment records.' })
  } else {
    for (const a of input.appointments.slice(0, 12)) {
      lines.push({
        kind: 'bullet',
        text: `${str(a.date)} ${str(a.time)} - ${str(a.doctorName)} (${str(a.specialty)}) | ${str(a.mode)} | Status: ${str(a.status)}`,
      })
    }
  }

  return renderLinesToPdfBuffer({
    docTitle: 'HEALIX - Patient Health Report',
    subtitle: `Patient: ${toPdfSafeText(p.fullName || input.account.name || input.account.email || 'Patient')}`,
    generatedAt: fmtDate(input.exportedAt),
    lines,
  })
}

export function buildTextSummaryPdfBuffer(params: {
  title: string
  patientName: string
  bodyText: string
}): Buffer {
  const paragraphs = String(params.bodyText || '')
    .split(/\r?\n/)
    .map((ln) => ln.trim())
    .filter(Boolean)

  const lines: PdfLine[] = [
    { kind: 'section', text: params.title },
    ...paragraphs.map<PdfLine>((p) =>
      /^[-*]\s+/.test(p) ? { kind: 'bullet', text: p.replace(/^[-*]\s+/, '') } : { kind: 'body', text: p },
    ),
  ]

  return renderLinesToPdfBuffer({
    docTitle: `HEALIX - ${params.title}`,
    subtitle: `Patient: ${toPdfSafeText(params.patientName || 'Patient')}`,
    generatedAt: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
    lines,
  })
}
