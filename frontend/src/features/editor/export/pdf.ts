import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { pdfText, type Report } from './report';

// Draws the EDT-10 report with jsPDF and jspdf-autotable. Linked cells get a real PDF link annotation
// (`doc.link`), so a reader can click any metric or price.

const MARGIN = 40;
const LINK = [37, 99, 235] as const;

/** Reads the pixel size of a PNG data URL, so the diagram keeps its aspect ratio. */
function imageSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error('The diagram image could not be read.'));
    image.src = dataUrl;
  });
}

export async function renderPdf(report: Report, diagram: string | null): Promise<Blob> {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const width = pageWidth - MARGIN * 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(report.title, MARGIN, MARGIN + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(90);
  let y = MARGIN + 24;
  for (const line of report.subtitle) {
    doc.text(pdfText(line), MARGIN, y);
    y += 13;
  }
  doc.setTextColor(0);

  if (diagram) {
    const size = await imageSize(diagram);
    const room = pageHeight - y - MARGIN;
    const scale = Math.min(width / size.width, room / size.height);
    doc.addImage(diagram, 'PNG', MARGIN, y + 6, size.width * scale, size.height * scale);
  }

  for (const section of report.sections) {
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(pdfText(section.title), MARGIN, MARGIN + 4);
    doc.setFont('helvetica', 'normal');
    let top = MARGIN + 14;
    if (section.note) {
      doc.setFontSize(9);
      doc.setTextColor(90);
      const lines = doc.splitTextToSize(pdfText(section.note), width) as string[];
      doc.text(lines, MARGIN, top + 6);
      top += lines.length * 11 + 6;
      doc.setTextColor(0);
    }
    if (section.rows.length === 0) {
      doc.setFontSize(9);
      doc.text('Nothing to list.', MARGIN, top + 12);
      continue;
    }
    autoTable(doc, {
      startY: top + 4,
      margin: { left: MARGIN, right: MARGIN },
      head: [section.head.map(pdfText)],
      body: section.rows.map((row) => row.map((cell) => pdfText(cell.text))),
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 3, overflow: 'linebreak' },
      headStyles: { fillColor: [38, 38, 44], textColor: 255 },
      didParseCell: (data) => {
        if (data.section !== 'body') return;
        if (section.rows[data.row.index]?.[data.column.index]?.url) {
          data.cell.styles.textColor = [...LINK];
        }
      },
      didDrawCell: (data) => {
        if (data.section !== 'body') return;
        const url = section.rows[data.row.index]?.[data.column.index]?.url;
        if (url) doc.link(data.cell.x, data.cell.y, data.cell.width, data.cell.height, { url });
      },
    });
  }
  return doc.output('blob');
}

export function downloadBlob(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
