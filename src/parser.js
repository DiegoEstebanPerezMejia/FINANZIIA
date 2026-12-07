const XLSX = require('xlsx');

// Etiquetas buscadas (se comparan sobre texto en minúsculas y sin acentos). El orden importa.
const PATTERNS = [
  ['utilidadBruta', /utilidad bruta|gross profit/],
  ['utilidadNeta', /utilidad neta|resultado neto|utilidad del ejercicio|utilidad \(perdida\) neta|net income|net profit/],
  ['utilidadOperacion', /utilidad (de )?operacion|utilidad operativa|operating income/],
  ['costoVentas', /costo de (ventas|venta|lo vendido|ventas netas)|cost of (goods|sales)/],
  ['gastosOperacion', /gastos (de )?(operacion|operativos|generales)|total (de )?gastos|operating expenses/],
  ['ingresos', /^(total )?(ingresos|ventas)( netas| totales| por ventas| de operacion)?$|ingresos totales|ventas netas|ventas totales|total (de )?ingresos|revenue|net sales/],
  ['activoCirculante', /activo (circulante|corriente)|current assets/],
  ['pasivoCirculante', /pasivo (circulante|a corto plazo|corto plazo|corriente)|current liabilities/],
  ['activoTotal', /^total (de )?activos?$|^activos? total(es)?$|total assets/],
  ['pasivoTotal', /^total (de )?pasivos?$|^pasivos? total(es)?$|total liabilities/],
  ['capital', /capital contable|total (de )?capital|patrimonio|total equity|stockholders/],
  ['efectivo', /^(efectivo|caja|bancos)\b|efectivo y equivalentes|^cash/],
  ['cuentasPorCobrar', /cuentas por cobrar|^clientes$|accounts receivable/],
  ['inventarios', /^inventarios?$|inventory/],
];

const norm = (s) =>
  String(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[:.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function toNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!/\d/.test(s)) return null;
  const negative = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s);
  const cleaned = s.replace(/[^0-9.]/g, '');
  if (!cleaned || cleaned === '.') return null;
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? (negative ? -n : n) : null;
}

function collect(entries) {
  // entries: [{ label, nums: number[] }]
  const metrics = {};
  for (const { label, nums } of entries) {
    if (!label || !nums.length) continue;
    const l = norm(label);
    if (l.length > 80) continue;
    for (const [key, re] of PATTERNS) {
      if (re.test(l)) {
        if (metrics[key] === undefined) metrics[key] = nums[0]; // primera cifra = periodo más reciente
        break;
      }
    }
  }
  return metrics;
}

function fromSheet(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const entries = [];
  const textParts = [];
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: null, raw: true });
    for (const row of rows) {
      const cells = row.filter((c) => c !== null && c !== '');
      if (!cells.length) continue;
      textParts.push(cells.join(' | '));
      const labelIdx = row.findIndex((c) => typeof c === 'string' && /[a-zA-ZáéíóúÁÉÍÓÚñÑ]/.test(c) && toNumber(c) === null);
      if (labelIdx === -1) continue;
      const nums = row
        .slice(labelIdx + 1)
        .map(toNumber)
        .filter((n) => n !== null);
      entries.push({ label: row[labelIdx], nums });
    }
  }
  return { entries, text: textParts.join('\n') };
}

function fromText(text) {
  const entries = [];
  const numRe = /\(?-?\$?\s?\d[\d,]*(?:\.\d+)?\)?/g;
  const onlyNums = /^[\s$()\-\d,.]+$/;
  // Algunos PDF entregan la etiqueta y sus cifras en líneas separadas:
  // una línea sin números (etiqueta) seguida de líneas que solo tienen números.
  let pending = null;
  const flush = () => {
    if (pending && pending.nums.length) entries.push(pending);
    pending = null;
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const matches = line.match(numRe);
    if (!matches) {
      flush();
      pending = { label: line, nums: [] };
      continue;
    }
    const idx = line.search(numRe);
    const label = line.slice(0, idx).replace(/[.\s$]+$/g, '');
    const nums = matches.map(toNumber).filter((n) => n !== null);
    if (label && nums.length) {
      flush();
      entries.push({ label, nums });
    } else if (!label && onlyNums.test(line) && pending) {
      pending.nums.push(...nums);
    }
  }
  flush();
  return { entries, text };
}

const IMAGE_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

// Lee con IA (visión). Requiere un modelo de IA con visión; lanza errores en español listos para mostrar.
async function viaAI(file, mime, ctx, reason) {
  const ai = require('./ai');
  if (!ai.aiEnabled()) throw new Error(reason + ' La lectura con IA no está configurada en este sitio.');
  if (!ai.aiVision()) throw new Error(reason + ' ' + ai.ERROR_MESSAGES.no_vision);
  const { metrics, error } = await ai.aiExtract({ userId: ctx.userId, buffer: file.buffer, mime });
  if (error) throw new Error(ai.ERROR_MESSAGES[error] || ai.ERROR_MESSAGES.api);
  return { metrics, text: 'Cifras leídas con IA a partir de un documento escaneado o imagen.', viaAI: true };
}

async function parseDocument(file, ctx = {}) {
  const name = file.originalname.toLowerCase();
  const ext = (name.match(/\.([a-z0-9]+)$/) || [])[1];
  let result;
  if (/\.(xlsx|xls|xlsm|ods)$/.test(name)) {
    result = fromSheet(file.buffer);
  } else if (/\.(csv|tsv)$/.test(name)) {
    result = fromSheet(file.buffer);
  } else if (IMAGE_MIME[ext]) {
    return viaAI(file, IMAGE_MIME[ext], ctx, 'Las imágenes se leen con IA.');
  } else if (name.endsWith('.pdf')) {
    const pdfParse = require('pdf-parse');
    const data = await pdfParse(file.buffer);
    if (!data.text || data.text.trim().length < 20)
      return viaAI(file, 'application/pdf', ctx, 'El PDF no contiene texto legible (parece escaneado).');
    result = fromText(data.text);
    const metrics = collect(result.entries);
    // PDF con texto pero con un formato que el lector no reconoció: se intenta con IA si está disponible
    if (!Object.keys(metrics).length && require('./ai').aiVision()) {
      try { return await viaAI(file, 'application/pdf', ctx, ''); } catch { /* se queda con el resultado vacío */ }
    }
    return { metrics, text: result.text };
  } else if (name.endsWith('.txt')) {
    result = fromText(file.buffer.toString('utf8'));
  } else {
    throw new Error('Formato no soportado. Usa Excel (.xlsx, .xls), CSV, PDF, TXT o una imagen (.png, .jpg, .webp).');
  }
  return { metrics: collect(result.entries), text: result.text };
}

module.exports = { parseDocument };
