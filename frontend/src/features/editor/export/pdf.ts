import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { pdfText, type Report } from './report';

// Draws the EDT-10 report with jsPDF and jspdf-autotable. Linked cells get a real PDF link annotation
// (`doc.link`), so a reader can click any metric or price.

const MARGIN = 40;
const LINK = [37, 99, 235] as const;
const INK = [24, 24, 27] as const;
const MUTED = [113, 113, 122] as const;
const RULE = [228, 228, 231] as const;

/** Status words in a cell get the same colours as the app: green, amber, red. */
const STATUS: Record<string, readonly [number, number, number]> = {
  healthy: [21, 128, 61],
  pass: [21, 128, 61],
  met: [21, 128, 61],
  warning: [180, 83, 9],
  critical: [198, 40, 40],
  fail: [198, 40, 40],
  infeasible: [198, 40, 40],
  elastic: [124, 58, 237],
};
const statusColour = (text: string) => STATUS[text.trim().toLowerCase().split(/[\s:]/)[0] ?? ''];

/** Reads the pixel size of a PNG data URL, so the diagram keeps its aspect ratio. */
function imageSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error('The diagram image could not be read.'));
    image.src = dataUrl;
  });
}

/** Longest side, in pixels, of the diagram as embedded: enough for a landscape A4 page, far below the PNG's. */
const DIAGRAM_MAX_PX = 2200;

/**
 * The exported PNG is sized for screens and can weigh several megabytes. The page shows it at about
 * 780 pt wide, so it is redrawn smaller and stored as a JPEG; on any failure the PNG is kept.
 */
async function embeddable(
  dataUrl: string,
  size: { width: number; height: number },
): Promise<{ data: string; format: 'JPEG' | 'PNG' }> {
  try {
    const ratio = Math.min(1, DIAGRAM_MAX_PX / Math.max(size.width, size.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(size.width * ratio);
    canvas.height = Math.round(size.height * ratio);
    const context = canvas.getContext('2d');
    if (!context) return { data: dataUrl, format: 'PNG' };
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The diagram image could not be read.'));
      image.src = dataUrl;
    });
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL('image/jpeg', 0.9), format: 'JPEG' };
  } catch {
    return { data: dataUrl, format: 'PNG' };
  }
}

export async function renderPdf(report: Report, diagram: string | null): Promise<Blob> {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const width = pageWidth - MARGIN * 2;

  // Cover: a dark title band, then the subtitle lines and the diagram.
  doc.setFillColor(...INK);
  doc.rect(0, 0, pageWidth, 64, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(255);
  doc.text(pdfText(report.title), MARGIN, 40);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  let y = 64 + 22;
  for (const line of report.subtitle) {
    doc.text(pdfText(line), MARGIN, y);
    y += 13;
  }
  doc.setTextColor(...INK);

  if (diagram) {
    const size = await imageSize(diagram);
    const room = pageHeight - y - MARGIN;
    const scale = Math.min(width / size.width, room / size.height);
    const image = await embeddable(diagram, size);
    doc.addImage(image.data, image.format, MARGIN, y + 6, size.width * scale, size.height * scale);
  }

  for (const section of report.sections) {
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(...INK);
    doc.text(pdfText(section.title), MARGIN, MARGIN + 4);
    doc.setDrawColor(...RULE);
    doc.line(MARGIN, MARGIN + 11, pageWidth - MARGIN, MARGIN + 11);
    doc.setFont('helvetica', 'normal');
    let top = MARGIN + 18;
    if (section.note) {
      doc.setFontSize(9);
      doc.setTextColor(...MUTED);
      const lines = doc.splitTextToSize(pdfText(section.note), width) as string[];
      doc.text(lines, MARGIN, top + 6);
      top += lines.length * 11 + 6;
      doc.setTextColor(...INK);
    }
    if (section.rows.length === 0) {
      doc.setFontSize(9);
      doc.text('Nothing to list.', MARGIN, top + 12);
      continue;
    }
    autoTable(doc, {
      startY: top + 4,
      head: [section.head.map(pdfText)],
      body: section.rows.map((row) => row.map((cell) => pdfText(cell.text))),
      theme: 'plain',
      styles: {
        font: 'helvetica',
        fontSize: 8.5,
        cellPadding: { top: 4, bottom: 4, left: 5, right: 5 },
        overflow: 'linebreak',
        textColor: [...INK],
        lineColor: [...RULE],
        lineWidth: { bottom: 0.5 },
      },
      headStyles: { fillColor: [244, 244, 245], textColor: [...MUTED], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [250, 250, 250] },
      // A table that runs over a page repeats its header row (the library default), and stays clear
      // of the footer.
      margin: { left: MARGIN, right: MARGIN, bottom: MARGIN + 12 },
      didParseCell: (data) => {
        if (data.section !== 'body') return;
        const cell = section.rows[data.row.index]?.[data.column.index];
        const colour = cell ? statusColour(cell.text) : undefined;
        if (colour) {
          data.cell.styles.textColor = [...colour];
          data.cell.styles.fontStyle = 'bold';
        }
        if (cell?.url) data.cell.styles.textColor = [...LINK];
      },
      didDrawCell: (data) => {
        if (data.section !== 'body') return;
        const url = section.rows[data.row.index]?.[data.column.index]?.url;
        if (url) doc.link(data.cell.x, data.cell.y, data.cell.width, data.cell.height, { url });
      },
    });
  }
  // Footer on every page: the product, the report and "Page n of N".
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(`SystemCraft  |  ${pdfText(report.title)}`, MARGIN, pageHeight - 20);
    doc.text(`Page ${page} of ${pages}`, pageWidth - MARGIN, pageHeight - 20, { align: 'right' });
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
