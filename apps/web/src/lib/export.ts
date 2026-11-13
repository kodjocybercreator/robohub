/**
 * Document libraries are pulled in on first use, never at page load.
 *
 * exceljs + jsPDF + jspdf-autotable together are ~1.3 MB; statically importing
 * them here would drag that cost into every page that merely offers a CSV
 * button. CSV needs no library at all, so it stays synchronous and free, while
 * the XLSX/PDF paths `await import(...)` inside the download call itself.
 */
export type ExportRow = (string | number)[]

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function stamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

/** RFC-4180-safe CSV with UTF-8 BOM so Excel opens accents correctly. */
export function downloadCsv(filename: string, headers: string[], rows: ExportRow[]): void {
  const escape = (v: string | number) => {
    const s = String(v ?? '')
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [
    headers.map(escape).join(','),
    ...rows.map((r) => r.map(escape).join(',')),
  ]
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
  saveBlob(blob, `${filename}-${stamp()}.csv`)
}

export async function downloadExcel(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: ExportRow[],
): Promise<void> {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(sheetName.slice(0, 31))

  const headRow = ws.addRow(headers)
  headRow.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  headRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC62828' } }
  headRow.alignment = { vertical: 'middle' }
  headRow.eachCell((c) => {
    c.border = { bottom: { style: 'thin', color: { argb: 'FF111111' } } }
  })

  rows.forEach((r) => ws.addRow(r))

  ws.columns = headers.map((h, i) => ({
    width: Math.max(14, Math.min(38, h.length + 6)),
    key: String(i),
  }))
  ws.views = [{ state: 'frozen', ySplit: 1 }]

  const buffer = await wb.xlsx.writeBuffer()
  saveBlob(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `${filename}-${stamp()}.xlsx`,
  )
}

export async function downloadPdf(
  filename: string,
  title: string,
  subtitle: string,
  headers: string[],
  rows: ExportRow[],
  institution = 'ROBOHUB Attendance System',
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])
  const doc = new jsPDF({ orientation: rows.length > 6 ? 'landscape' : 'portrait', unit: 'pt' })
  const pageWidth = doc.internal.pageSize.getWidth()

  // Brand letterhead
  doc.setFillColor(17, 17, 17)
  doc.rect(0, 0, pageWidth, 74, 'F')
  doc.setFillColor(198, 40, 40)
  doc.rect(0, 74, pageWidth, 4, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(17)
  doc.text('ROBOHUB', 40, 34)
  doc.setFontSize(8)
  doc.setTextColor(247, 243, 233)
  doc.setFont('helvetica', 'normal')
  doc.text('ATTENDANCE SYSTEM', 40, 48)
  doc.text('SCAN. VERIFY. ATTEND.', 40, 60)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(255, 255, 255)
  doc.text(doc.splitTextToSize(title, 300), pageWidth - 40, 34, { align: 'right' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(210, 210, 210)
  doc.text(doc.splitTextToSize(subtitle, 300), pageWidth - 40, 56, { align: 'right' })

  autoTable(doc, {
    head: [headers],
    body: rows.map((r) => r.map(String)),
    startY: 96,
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 5, textColor: [17, 17, 17] },
    headStyles: { fillColor: [198, 40, 40], textColor: 255, fontStyle: 'bold', fontSize: 8 },
    alternateRowStyles: { fillColor: [247, 243, 233] },
    margin: { left: 40, right: 40 },
    didDrawPage: () => {
      const h = doc.internal.pageSize.getHeight()
      doc.setFontSize(7)
      doc.setTextColor(130, 130, 130)
      doc.text(
        `${institution} · Generated ${new Date().toLocaleString('en-GB')}`,
        40,
        h - 18,
      )
      doc.text('LEARN · BUILD · INNOVATE · INSPIRE', pageWidth - 40, h - 18, {
        align: 'right',
      })
    },
  })

  doc.save(`${filename}-${stamp()}.pdf`)
}

export interface AttendanceReceiptFields {
  studentName: string
  universityId: string
  programme: string
  course: string
  section: string
  lecturer: string
  classroom: string
  sessionDate: string
  checkInTime: string
  reference: string
  verificationMethod: string
  faceMethod: 'face' | 'alternative' | 'not-required'
}

/**
 * Single-page attendance confirmation receipt.
 *
 * Letterhead matches `downloadPdf`; the body is a Field/Information layout
 * with a green confirmation bar (RGB 21,127,61 = the app's success colour).
 * Only WinAnsi-safe glyphs are used so nothing renders as a box.
 */
export async function downloadAttendanceReceipt(
  fields: AttendanceReceiptFields,
  institution = 'ROBOHUB Attendance System',
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const LEFT = 40
  const RIGHT = pageWidth - 40
  const CONTENT = RIGHT - LEFT

  /* ---------------- Letterhead (same as downloadPdf) ---------------- */

  doc.setFillColor(17, 17, 17)
  doc.rect(0, 0, pageWidth, 74, 'F')
  doc.setFillColor(198, 40, 40)
  doc.rect(0, 74, pageWidth, 4, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(17)
  doc.text('ROBOHUB', 40, 34)
  doc.setFontSize(8)
  doc.setTextColor(247, 243, 233)
  doc.setFont('helvetica', 'normal')
  doc.text('ATTENDANCE SYSTEM', 40, 48)
  doc.text('SCAN. VERIFY. ATTEND.', 40, 60)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(255, 255, 255)
  doc.text('ATTENDANCE RECEIPT', RIGHT, 34, { align: 'right' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(210, 210, 210)
  doc.text('Official record of a verified check-in', RIGHT, 56, { align: 'right' })

  /* ---------------- Green confirmation bar ---------------- */

  let y = 104
  doc.setFillColor(21, 127, 61)
  doc.roundedRect(LEFT, y, CONTENT, 54, 8, 8, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.text('ATTENDANCE RECORDED', LEFT + 18, y + 24)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(227, 245, 234)
  doc.text(
    doc.splitTextToSize(
      'Your identity, classroom beacon and face checks all passed. Keep this receipt for your records.',
      CONTENT - 36,
    ),
    LEFT + 18,
    y + 41,
  )
  y += 54 + 22

  /* ---------------- Student identity block ---------------- */

  doc.setFillColor(247, 243, 233)
  doc.roundedRect(LEFT, y, CONTENT, 58, 8, 8, 'F')
  doc.setTextColor(17, 17, 17)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.text(fields.studentName, LEFT + 16, y + 24)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(119, 119, 119)
  doc.text(`${fields.universityId}  ·  ${fields.programme}`, LEFT + 16, y + 41)
  doc.setFontSize(8)
  doc.text(`Issued ${new Date().toLocaleString('en-GB')}`, RIGHT - 16, y + 41, {
    align: 'right',
  })
  y += 58 + 20

  /* ---------------- Field / Information table ---------------- */

  const rows: string[][] = [
    ['Course', fields.course],
    ['Class', fields.section],
    ['Lecturer', fields.lecturer],
    ['Classroom', fields.classroom],
    ['Session date', fields.sessionDate],
    ['Check-in time', fields.checkInTime],
    ['Verification', fields.verificationMethod],
    ['Identity check', faceLabel(fields.faceMethod)],
    ['Reference', fields.reference],
  ]

  autoTable(doc, {
    head: [['Field', 'Information']],
    body: rows,
    startY: y,
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 6, textColor: [17, 17, 17] },
    headStyles: {
      fillColor: [198, 40, 40],
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    alternateRowStyles: { fillColor: [252, 250, 245] },
    columnStyles: {
      0: { cellWidth: 130, fontStyle: 'bold', fillColor: [247, 243, 233] },
      1: { cellWidth: 'auto' },
    },
    margin: { left: LEFT, right: LEFT },
  })

  /* ---------------- Three green badges ---------------- */

  // autotable advances the cursor; re-read it from the API result.
  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
    ?.finalY
  y = (finalY ?? y) + 22

  const badges = ['QR code verified', 'Beacon verified', 'Identity verified']
  const badgeGap = 8
  const badgeWidth = (CONTENT - badgeGap * 2) / 3
  doc.setFillColor(21, 127, 61)
  badges.forEach((label, i) => {
    const x = LEFT + i * (badgeWidth + badgeGap)
    doc.roundedRect(x, y, badgeWidth, 30, 6, 6, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    doc.text(doc.splitTextToSize(label, badgeWidth - 14), x + badgeWidth / 2, y + 18, {
      align: 'center',
    })
  })
  y += 30 + 18

  /* ---------------- Closing message ---------------- */

  doc.setTextColor(119, 119, 119)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.text(
    doc.splitTextToSize(
      'This receipt was generated by the ROBOHUB Attendance System. Verify any reference number with your lecturer or department. Facial verification adds a strong identity check but is not foolproof — see docs/BIOMETRICS.md in the project repository.',
      CONTENT,
    ),
    LEFT,
    y,
  )

  /* ---------------- Footer ---------------- */

  doc.setFontSize(7)
  doc.setTextColor(130, 130, 130)
  doc.text(`${institution} · Generated ${new Date().toLocaleString('en-GB')}`, LEFT, pageHeight - 18)
  doc.text('LEARN · BUILD · INNOVATE · INSPIRE', RIGHT, pageHeight - 18, { align: 'right' })

  doc.save(`ROBOHUB-attendance-${fields.reference}-${stamp()}.pdf`)
}

function faceLabel(method: AttendanceReceiptFields['faceMethod']): string {
  if (method === 'face') return 'Face verified against your registered template'
  if (method === 'alternative') return 'Assisted identity check approved by your lecturer'
  return 'Not required by institution policy'
}
