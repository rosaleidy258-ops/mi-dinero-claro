import { strToU8, zipSync } from 'fflate';
import PDFDocument from 'pdfkit';
import { formatear } from '../../shared/dinero.ts';
import { fechaCorta } from '../../shared/fechas.ts';
import type { PorCategoria, Resumen } from './analisis.ts';

export interface FilaExport { fecha: string; tipo: string; descripcion: string; categoria: string | null; cuenta: string; contraparte: string | null; metodo_pago: string; efecto: string; notas: string | null }
export interface DatosReporte { nombre: string; demo: boolean; moneda: string; inicio: string; fin: string; generado: string; resumen: Resumen; gastos: PorCategoria[]; ingresos: PorCategoria[]; filas: FilaExport[] }

const TIPO: Record<string, string> = { ingreso: 'Ingreso', gasto: 'Gasto', transferencia: 'Transferencia', pago_capital: 'Pago de deuda (capital)', desembolso: 'Préstamo recibido' };
const METODO: Record<string, string> = { efectivo: 'Efectivo', tarjeta_debito: 'Tarjeta de débito', tarjeta_credito: 'Tarjeta de crédito', transferencia: 'Transferencia', cheque: 'Cheque', pago_movil: 'Pago móvil', otro: 'Otro' };
const COLUMNAS = ['Fecha', 'Tipo', 'Descripción', 'Categoría', 'Cuenta', 'Otra cuenta', 'Método', 'Importe', 'Notas'];
const celdas = (f: FilaExport) => [f.fecha, TIPO[f.tipo] ?? f.tipo, f.descripcion, f.categoria ?? '', f.cuenta, f.contraparte ?? '', METODO[f.metodo_pago] ?? f.metodo_pago, f.efecto, f.notas ?? ''];

/** Un texto que empieza por = + - @ se ejecutaría como fórmula al abrir el CSV en Excel. */
const neutral = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
export function aCSV(d: DatosReporte): Buffer {
  const esc = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lineas = [COLUMNAS, ...d.filas.map((f) => celdas(f).map((c, i) => (i === 7 || i === 0 ? c : neutral(c))))];
  return Buffer.from('\ufeff' + lineas.map((l) => l.map(esc).join(',')).join('\r\n') + '\r\n', 'utf8');
}

// ─── XLSX mínimo (OOXML): textos en línea e importes como números con formato de 2 decimales ───
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
type Celda = string | { n: string } | { h: string };
const col = (i: number) => String.fromCharCode(65 + i);
function hoja(filas: Celda[][], anchos: number[]): string {
  const cuerpo = filas.map((f, r) => `<row r="${r + 1}">${f.map((c, i) => {
    const ref = `${col(i)}${r + 1}`;
    if (typeof c === 'object' && 'n' in c) return `<c r="${ref}" s="1"><v>${c.n}</v></c>`;
    const [t, s] = typeof c === 'object' ? [c.h, ' s="2"'] : [c, ''];
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(t)}</t></is></c>`;
  }).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${cuerpo}</sheetData></worksheet>`;
}
export function aXLSX(d: DatosReporte): Buffer {
  const res: Celda[][] = [
    [{ h: 'Mi Dinero Claro — Reporte' }], ...(d.demo ? [['DATOS DE DEMOSTRACIÓN (ficticios)']] : []), ['Período', `${fechaCorta(d.inicio)} al ${fechaCorta(d.fin)}`], ['Moneda', d.moneda], [],
    [{ h: 'Resumen' }], ['Ingresos', { n: d.resumen.ingresos }], ['Gastos', { n: d.resumen.gastos }], ['Ahorro (ingresos − gastos)', { n: d.resumen.ahorro }],
    ['Aportes netos a metas', { n: d.resumen.aportes_metas }], ['Capital pagado a deudas', { n: d.resumen.capital_deudas }], [],
    [{ h: 'Gastos por categoría' }], ...d.gastos.map((c) => [c.nombre, { n: c.total }]), [], [{ h: 'Ingresos por categoría' }], ...d.ingresos.map((c) => [c.nombre, { n: c.total }]),
  ];
  const mov: Celda[][] = [COLUMNAS.map((h) => ({ h })), ...d.filas.map((f) => celdas(f).map((c, i): Celda => (i === 7 ? { n: c } : c)))];
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006';
  const T = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const f: Record<string, string> = {
    '[Content_Types].xml': `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${T}.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="${T}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${T}.styles+xml"/></Types>`,
    '_rels/.rels': `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${X}<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="Resumen" sheetId="1" r:id="rId1"/><sheet name="Movimientos" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${X}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF064E35"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': hoja(res, [36, 26]),
    'xl/worksheets/sheet2.xml': hoja(mov, [12, 24, 36, 24, 22, 22, 20, 16, 30]),
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8(v)]))));
}

export function aPDF(d: DatosReporte): Promise<Buffer> {
  return new Promise((ok, mal) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 48, bufferPages: true, info: { Title: 'Reporte · Mi Dinero Claro' } });
    const partes: Buffer[] = [];
    doc.on('data', (b: Buffer) => partes.push(b)).on('end', () => ok(Buffer.concat(partes))).on('error', mal);
    const verde = '#064E35', gris = '#5c655f', ancho = doc.page.width - 96;
    const din = (v: string) => formatear(v, d.moneda).replace('−', '-'); // Helvetica estándar no incluye el signo menos tipográfico
    const limpio = (s: string) => s.replace(/[^\u0020-\u007e\u00a0-\u00ff]/g, '?');
    doc.fillColor(verde).font('Helvetica-Bold').fontSize(20).text('Mi Dinero Claro');
    doc.fillColor(gris).font('Helvetica').fontSize(10).text(`Reporte del ${fechaCorta(d.inicio)} al ${fechaCorta(d.fin)}  ·  ${limpio(d.nombre)}  ·  Generado el ${fechaCorta(d.generado)}`);
    if (d.demo) doc.fillColor('#8a5a00').font('Helvetica-Bold').text('DATOS DE DEMOSTRACIÓN: cifras ficticias');
    doc.moveDown(1);
    const titulo = (t: string) => { if (doc.y > 640) doc.addPage(); doc.moveDown(0.6).fillColor(verde).font('Helvetica-Bold').fontSize(13).text(t, 48).moveDown(0.3); };
    const linea = (a: string, b: string, negrita = false) => {
      if (doc.y > 710) doc.addPage();
      const y = doc.y;
      doc.fillColor('#1d2b24').font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).text(limpio(a), 48, y, { width: ancho - 140, height: 13, ellipsis: true }).text(b, 48 + ancho - 140, y, { width: 140, align: 'right' });
      doc.y = y + 16;
    };
    titulo('Resumen');
    linea('Ingresos', din(d.resumen.ingresos)); linea('Gastos', din(d.resumen.gastos)); linea('Ahorro (ingresos - gastos)', din(d.resumen.ahorro), true);
    linea('Aportes netos a metas', din(d.resumen.aportes_metas)); linea('Capital pagado a deudas', din(d.resumen.capital_deudas));
    if (d.gastos.length) { titulo('Gastos por categoría'); for (const c of d.gastos) linea(`${c.nombre}  (${c.porcentaje}%)`, din(c.total)); }
    if (d.ingresos.length) { titulo('Ingresos por categoría'); for (const c of d.ingresos) linea(`${c.nombre}  (${c.porcentaje}%)`, din(c.total)); }
    titulo(`Movimientos (${d.filas.length})`);
    for (const f of d.filas) linea(`${fechaCorta(f.fecha)}   ${f.descripcion}  ·  ${f.categoria ?? TIPO[f.tipo]}  ·  ${f.cuenta}${f.contraparte ? ' > ' + f.contraparte : ''}`, din(f.efecto));
    doc.moveDown(1).fillColor(gris).font('Helvetica').fontSize(8).text('Las transferencias entre cuentas y el capital de deudas no se cuentan como gasto. Documento informativo generado a partir de tus registros; no es un estado bancario ni asesoría financiera.', 48, doc.y, { width: ancho });
    const { count } = doc.bufferedPageRange();
    for (let i = 0; i < count; i++) { doc.switchToPage(i); doc.page.margins.bottom = 0; doc.fillColor(gris).fontSize(8).text(`Página ${i + 1} de ${count}`, 48, 750, { width: ancho, align: 'right', lineBreak: false }); }
    doc.end();
  });
}
