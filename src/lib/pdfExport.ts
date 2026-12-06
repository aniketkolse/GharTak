/**
 * Zero-dependency, standards-compliant PDF 1.4 report builder for GharTak DPDP personal data export.
 * Produces a clean multi-page A4 PDF readable directly on Android/iOS PDF viewers & Google Drive.
 */

interface PdfLineItem {
  text: string;
  size: number;
  bold?: boolean;
  indent?: number;
  spaceBefore?: number;
  colorRgb?: [number, number, number];
}

function toPdfSafeAscii(input: string): string {
  // Replace common Unicode punctuation & Indian Rupee sign with crisp PDF WinAnsi/ASCII equivalents
  return input
    .replace(/₹/g, 'INR ')
    .replace(/[→➔➜]/g, '->')
    .replace(/[←]/g, '<-')
    .replace(/[↔]/g, '<->')
    .replace(/[·•]/g, '-')
    .replace(/[—–]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfString(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLine(text: string, maxChars: number): string[] {
  const safe = toPdfSafeAscii(text);
  if (!safe) return [''];
  if (safe.length <= maxChars) return [safe];
  const words = safe.split(' ');
  const out: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      out.push(current);
      current = w;
    }
  }
  if (current) out.push(current);
  return out;
}

function buildPdfBytes(items: PdfLineItem[]): Uint8Array {
  const PAGE_W = 595; // A4 width in pt
  const PAGE_H = 842; // A4 height in pt
  const MARGIN_X = 44;
  const TOP_Y = 788;
  const BOTTOM_Y = 56;

  // Paginate items into PDF content streams
  const pageStreams: string[] = [];
  let cmds: string[] = [];
  let y = TOP_Y;

  const startNewPage = (isFirst: boolean) => {
    if (cmds.length > 0) {
      pageStreams.push(cmds.join('\n'));
    }
    cmds = [];
    y = TOP_Y;

    if (isFirst) {
      // Dark navy header banner
      cmds.push('0.07 0.11 0.21 rg');
      cmds.push(`${MARGIN_X} ${PAGE_H - 96} ${PAGE_W - MARGIN_X * 2} 54 re f`);
      // Pink accent underline
      cmds.push('0.88 0.11 0.45 rg');
      cmds.push(`${MARGIN_X} ${PAGE_H - 99} ${PAGE_W - MARGIN_X * 2} 3 re f`);
      // Banner title
      cmds.push('BT');
      cmds.push('/F2 16 Tf');
      cmds.push('1 1 1 rg');
      cmds.push(`${MARGIN_X + 14} ${PAGE_H - 66} Td`);
      cmds.push(`(${escapePdfString('GharTak Pune - Personal Data Export Report')}) Tj`);
      cmds.push('ET');

      cmds.push('BT');
      cmds.push('/F1 9.5 Tf');
      cmds.push('0.82 0.87 0.96 rg');
      cmds.push(`${MARGIN_X + 14} ${PAGE_H - 84} Td`);
      cmds.push(
        `(${escapePdfString('India DPDP Act, 2023 (Section 11) - On-Device Commuter Data Summary')}) Tj`
      );
      cmds.push('ET');
      y = PAGE_H - 122;
    }
  };

  startNewPage(true);

  for (const item of items) {
    const indent = item.indent ?? 0;
    const maxChars = Math.max(36, Math.floor((PAGE_W - MARGIN_X * 2 - indent) / (item.size * 0.54)));
    const lines = wrapLine(item.text, maxChars);
    const lineHeight = Math.round(item.size * 1.42);
    const spaceBefore = item.spaceBefore ?? 0;

    if (y - spaceBefore - lines.length * lineHeight < BOTTOM_Y) {
      startNewPage(false);
    }

    y -= spaceBefore;
    const [r, g, b] = item.colorRgb ?? [0.12, 0.13, 0.16];
    const fontKey = item.bold ? '/F2' : '/F1';

    for (const line of lines) {
      if (y - lineHeight < BOTTOM_Y) {
        startNewPage(false);
      }
      cmds.push('BT');
      cmds.push(`${fontKey} ${item.size} Tf`);
      cmds.push(`${r.toFixed(2)} ${g.toFixed(2)} ${b.toFixed(2)} rg`);
      cmds.push(`${MARGIN_X + indent} ${y} Td`);
      cmds.push(`(${escapePdfString(line)}) Tj`);
      cmds.push('ET');
      y -= lineHeight;
    }
  }

  if (cmds.length > 0) {
    pageStreams.push(cmds.join('\n'));
  }

  // Add subtle footer with page number on every page
  const totalPages = pageStreams.length;
  for (let i = 0; i < totalPages; i += 1) {
    const footer = [
      '0.85 0.87 0.91 RG',
      '0.5 w',
      `${MARGIN_X} 40 m ${PAGE_W - MARGIN_X} 40 l S`,
      'BT',
      '/F1 8.5 Tf',
      '0.42 0.45 0.52 rg',
      `${MARGIN_X} 26 Td`,
      `(${escapePdfString(`GharTak Pune | Zero-Login Civic Transit Companion | Page ${i + 1} of ${totalPages}`)}) Tj`,
      'ET',
    ].join('\n');
    pageStreams[i] = `${pageStreams[i]}\n${footer}`;
  }

  // Assemble PDF objects:
  // 1: Catalog, 2: Pages, 3: Helvetica (/F1), 4: Helvetica-Bold (/F2), then pairs of (Page, Content)
  const objects: string[] = [];
  const pageObjIds: number[] = [];

  // Placeholder slots for 1..4
  objects.push(''); // 1
  objects.push(''); // 2
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); // 3
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'); // 4

  const encoder = new TextEncoder();

  for (const stream of pageStreams) {
    const contentObjId = objects.length + 1;
    const streamLen = encoder.encode(stream).length;
    objects.push(`<< /Length ${streamLen} >>\nstream\n${stream}\nendstream`);

    const pageObjId = objects.length + 1;
    pageObjIds.push(pageObjId);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`
    );
  }

  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`;

  // Serialize with exact byte offsets
  const chunks: string[] = ['%PDF-1.4\n'];
  let byteOffset = encoder.encode(chunks[0]).length;
  const offsets: number[] = [0];

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(byteOffset);
    const objStr = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    chunks.push(objStr);
    byteOffset += encoder.encode(objStr).length;
  }

  const xrefOffset = byteOffset;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n`, '0000000000 65535 f \n'];
  for (let i = 1; i <= objects.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const fullPdf = chunks.join('') + xrefLines.join('') + trailer;
  return encoder.encode(fullPdf);
}

export function buildPersonalDataPdfBlob(payload: Record<string, unknown>): Blob {
  const exportedAt =
    typeof payload.exportedAt === 'string' ? payload.exportedAt : new Date().toISOString();
  const lang = typeof payload.language === 'string' ? payload.language : 'en';
  const consent = (payload.dpdpConsent ?? {}) as Record<string, unknown>;
  const manualOrigin =
    typeof payload.manualOriginText === 'string' && payload.manualOriginText.trim()
      ? payload.manualOriginText.trim()
      : 'Not set (uses on-demand GPS when enabled)';
  const savedDaily = payload.savedDailyTrip as Record<string, unknown> | null | undefined;
  const savedTrips = Array.isArray(payload.savedTripsList)
    ? (payload.savedTripsList as Array<Record<string, unknown>>)
    : [];
  const helperActions = typeof payload.helperActionsCount === 'number' ? payload.helperActionsCount : 0;
  const pushEnabled = Boolean(payload.pushEnabled);
  const storageKeys = Array.isArray(payload.localStorageKeysPresent)
    ? (payload.localStorageKeysPresent as string[])
    : [];

  const boolLabel = (v: unknown) => (v === true ? 'ENABLED (Consent Granted)' : 'DISABLED (Consent Withdrawn)');

  const items: PdfLineItem[] = [
    {
      text: '1. Overview & Export Metadata',
      size: 12,
      bold: true,
      spaceBefore: 4,
      colorRgb: [0.08, 0.24, 0.56],
    },
    { text: `Exported On (UTC): ${exportedAt}`, size: 10, indent: 8, spaceBefore: 3 },
    { text: 'Account Model: Zero-Login Commuter Profile (No email, phone, or password stored)', size: 10, indent: 8 },
    { text: `Selected Language: ${lang.toUpperCase()}`, size: 10, indent: 8 },
    { text: `Consent Framework Version: ${String(consent.version || 'DPDP-2025-v1')}`, size: 10, indent: 8 },
    { text: `Push Notification Alerts: ${pushEnabled ? 'Enabled' : 'Disabled'}`, size: 10, indent: 8 },
    { text: `Local Community Helper Actions Count: ${helperActions}`, size: 10, indent: 8 },

    {
      text: '2. Your DPDP Act (2023) Granular Consent Settings',
      size: 12,
      bold: true,
      spaceBefore: 14,
      colorRgb: [0.08, 0.24, 0.56],
    },
    { text: `On-Demand GPS Location: ${boolLabel(consent.gpsLocation)}`, size: 10, indent: 8, spaceBefore: 3 },
    { text: `Gemini Voice & Camera Sign Guide: ${boolLabel(consent.cameraVoiceAi)}`, size: 10, indent: 8 },
    { text: `Local Trip & Session History: ${boolLabel(consent.localHistory)}`, size: 10, indent: 8 },
    { text: `Anonymous 30-Min Exit Reports: ${boolLabel(consent.crowdReports)}`, size: 10, indent: 8 },
    {
      text: `Consent Last Updated: ${String(consent.updatedAtIso || exportedAt)}`,
      size: 9.5,
      indent: 8,
      colorRgb: [0.35, 0.39, 0.46],
    },

    {
      text: '3. Commute Preferences Stored Locally on Your Device',
      size: 12,
      bold: true,
      spaceBefore: 14,
      colorRgb: [0.08, 0.24, 0.56],
    },
    { text: `Manual Starting Location: ${manualOrigin}`, size: 10, indent: 8, spaceBefore: 3 },
    {
      text: savedDaily
        ? `Primary Daily Commute: ${String(savedDaily.originName || 'Live GPS')} -> ${String(savedDaily.destinationName || savedDaily.query || '')}`
        : 'Primary Daily Commute: None saved',
      size: 10,
      indent: 8,
    },
    {
      text: `Total Saved Commutes on Device: ${savedTrips.length}`,
      size: 10,
      indent: 8,
    },
  ];

  if (savedTrips.length > 0) {
    savedTrips.forEach((tr, idx) => {
      const origin = String(tr.originName || 'Live GPS');
      const dest = String(tr.destinationName || tr.query || 'Destination');
      const exit = tr.recommendedExit ? ` (${String(tr.recommendedExit)})` : '';
      items.push({
        text: `${idx + 1}. ${origin} -> ${dest}${exit}`,
        size: 9.5,
        indent: 16,
      });
    });
  }

  items.push(
    {
      text: '4. Browser Storage Keys Present on This Device',
      size: 12,
      bold: true,
      spaceBefore: 14,
      colorRgb: [0.08, 0.24, 0.56],
    },
    {
      text:
        storageKeys.length > 0
          ? storageKeys.join(', ')
          : 'No GharTak localStorage keys currently stored.',
      size: 9.5,
      indent: 8,
      spaceBefore: 3,
      colorRgb: [0.25, 0.28, 0.34],
    },
    {
      text: '5. Privacy Guarantees & Grievance Redressal (India)',
      size: 12,
      bold: true,
      spaceBefore: 14,
      colorRgb: [0.08, 0.24, 0.56],
    },
    {
      text: '- Camera frames used in Sign Guide are face-blurred on-device and never stored on any server.',
      size: 9.5,
      indent: 8,
      spaceBefore: 3,
    },
    {
      text: '- Anonymous exit reports expire automatically after 30 minutes and carry zero personal identifiers.',
      size: 9.5,
      indent: 8,
    },
    {
      text: '- You can erase all local browser data anytime via Settings -> Privacy & Security -> Clear All Local Data.',
      size: 9.5,
      indent: 8,
    },
    {
      text: '- Grievance Officer (DPDP Act, 2023 & IT Rules, 2021): grievance@ghartak.in (Ack <= 24h, Disposal <= 15 days).',
      size: 9.5,
      indent: 8,
    }
  );

  const bytes = buildPdfBytes(items);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}
