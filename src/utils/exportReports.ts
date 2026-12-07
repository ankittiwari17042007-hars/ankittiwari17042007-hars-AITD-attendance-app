// PDF libraries (jsPDF + autotable) are loaded dynamically on export to keep initial bundle small.

export interface ExportTableOptions {
  filename: string;
  title: string;
  subtitle?: string;
  generatedBy?: string;
  headers: string[];
  rows: (string | number)[][];
  summaryLines?: string[];
}

export function neutralizeCsvCell(val: string | number): string {
  const str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function exportAttendanceCsv(options: ExportTableOptions): void {
  const escapeCsv = (val: string | number) => `"${neutralizeCsvCell(val).replace(/"/g, '""')}"`;
  const lines: string[] = [
    options.headers.map(escapeCsv).join(','),
    ...options.rows.map((row) => row.map(escapeCsv).join(',')),
  ];

  // Add BOM for clean Excel UTF-8 support
  const csvContent = '\uFEFF' + lines.join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = options.filename.endsWith('.csv') ? options.filename : `${options.filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function exportAttendancePdf(options: ExportTableOptions): Promise<void> {
  const [{ jsPDF }, autoTableMod] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const autoTable = autoTableMod.default;
  const doc = new jsPDF({
    orientation: options.headers.length > 6 ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 40;

  // Institute Header Banner
  doc.setFillColor(15, 23, 42); // Slate 900
  doc.rect(0, 0, pageWidth, 76, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('AITD — Ambedkar Institute of Technology for Divyangjan', marginX, 30);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(199, 210, 254);
  doc.text(options.title, marginX, 48);

  if (options.subtitle) {
    doc.setFontSize(8.5);
    doc.setTextColor(148, 163, 184);
    doc.text(options.subtitle, marginX, 62);
  }

  // Right-aligned metadata
  const dateStr = `Generated: ${new Date().toLocaleDateString('en-IN')} ${new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(dateStr, pageWidth - marginX, 32, { align: 'right' });

  if (options.generatedBy) {
    doc.text(`Prepared by: ${options.generatedBy}`, pageWidth - marginX, 48, { align: 'right' });
  }

  let startY = 94;

  // Optional summary callouts
  if (options.summaryLines && options.summaryLines.length > 0) {
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    options.summaryLines.forEach((line, idx) => {
      doc.text(line, marginX, startY + idx * 14);
    });
    startY += options.summaryLines.length * 14 + 8;
  }

  autoTable(doc, {
    startY,
    head: [options.headers],
    body: options.rows.map((r) => r.map((cell) => String(cell))),
    margin: { left: marginX, right: marginX },
    styles: {
      fontSize: 8.5,
      cellPadding: 6,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: [67, 56, 202], // Indigo 700
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    didParseCell: (data) => {
      if (data.section === 'body') {
        const text = String(data.cell.raw || '').trim().toUpperCase();
        if (text === 'CRITICAL' || text === 'ABSENT') {
          data.cell.styles.textColor = [190, 18, 60];
          data.cell.styles.fontStyle = 'bold';
        } else if (text === 'WARNING') {
          data.cell.styles.textColor = [180, 83, 9];
          data.cell.styles.fontStyle = 'bold';
        } else if (text === 'SAFE' || text === 'PRESENT') {
          data.cell.styles.textColor = [4, 120, 87];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
    didDrawPage: (data) => {
      const pageCount = doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `AITD Attendance Manager · Page ${data.pageNumber} of ${pageCount}`,
        marginX,
        doc.internal.pageSize.getHeight() - 20
      );
    },
  });

  const safeName = options.filename.endsWith('.pdf') ? options.filename : `${options.filename}.pdf`;
  doc.save(safeName);
}
