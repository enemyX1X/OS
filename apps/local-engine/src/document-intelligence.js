const FIELD_PATTERNS = {
  invoiceNumber: [/\b(?:invoice|tax invoice|bill)[ \t]*(?:no\.?|number|#)?[ \t]*:?[ \t]*([A-Z0-9][A-Z0-9\/-]{2,})/i, /\bINV[-/ ]?\d{3,}(?:[-/]\d+)*\b/i],
  purchaseOrderNumber: [/\b(?:purchase order|P\.?O\.?|PO)[ \t]*(?:no\.?|number|#)?[ \t]*:?[ \t]*([A-Z0-9][A-Z0-9\/-]{2,})/i],
  receiptNumber: [/\b(?:receipt|transaction)[ \t]*(?:no\.?|number|#)?[ \t]*:?[ \t]*([A-Z0-9][A-Z0-9\/-]{2,})/i],
  supplierName: [/\b(?:supplier|vendor|sold by|issued by|from)\s*:?\s*([^\n]{2,100})/i],
  invoiceDate: [/\b(?:invoice date|bill date|date)\s*:?\s*(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4})/i],
  documentDate: [/\b(?:document date|order date|receipt date|date issued)\s*:?\s*(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4})/i],
  effectiveDate: [/\b(?:effective date|commencement date|starts on)\s*:?\s*(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4})/i],
  expiryDate: [/\b(?:expiry date|expiration date|expires on|end date)\s*:?\s*(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4})/i],
  buyerName: [/\b(?:buyer|customer|bill to|ship to)\s*:?\s*([^\n]{2,100})/i],
  contractValue: [/\b(?:contract value|agreement value|total consideration)\s*[: ]\s*(?:INR|USD|EUR|₹|\$)?\s*([\d,]+(?:\.\d{1,2})?)/i],
  dueDate: [/\b(?:due date|payment due)\s*:?\s*(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4})/i],
  subtotal: [/\b(?:sub ?total|taxable value)\s*[: ]\s*(?:INR|USD|EUR|₹|\$)?\s*([\d,]+(?:\.\d{1,2})?)/i],
  taxAmount: [/\b(?:total tax|tax amount|GST|IGST|CGST|SGST|VAT)\s*(?:\([^)]*\))?\s*[: ]\s*(?:INR|USD|EUR|₹|\$)?\s*([\d,]+(?:\.\d{1,2})?)/i],
  totalAmount: [/\b(?:grand total|amount due|invoice total|total payable|total)\s*[: ]\s*(?:INR|USD|EUR|₹|\$)?\s*([\d,]+(?:\.\d{1,2})?)/i],
  currency: [/\b(INR|USD|EUR|GBP|AUD|CAD)\b/i, /(₹|\$|€|£)/]
};
const LABELS = {
  invoice: ['invoice','tax invoice','bill to','invoice number'],
  purchase_order: ['purchase order','purchase order no','po number','po no'],
  receipt: ['receipt','cash memo','payment received','transaction id'],
  contract: ['agreement','contract','whereas','terms and conditions','hereby agree','party of the first part'],
  form: ['application form','registration form','form number','please fill','date of birth']
};
function numeric(value) {
  if (value == null) return null;
  const n = Number(String(value).replace(/,/g, '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}
function detectType(text) {
  const lower = text.toLowerCase();
  const scores = Object.entries(LABELS).map(([type, words]) => [type, words.reduce((n, word) => n + (lower.includes(word) ? 1 : 0), 0)]);
  scores.sort((a,b) => b[1]-a[1]);
  return { type: scores[0][1] ? scores[0][0] : 'unknown', scores: Object.fromEntries(scores) };
}
function findField(text, patterns) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      const value = (match[1] || match[0]).trim().replace(/[,:;]+$/, '');
      return { value, confidence: match[1] ? 0.88 : 0.72, evidence: match[0], status: 'found' };
    }
  }
  return { value: null, confidence: 0, evidence: null, status: 'missing' };
}
function extractTables(text) {
  const rows = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const tables = [];
  for (let i=0;i<rows.length;i++) {
    const line = rows[i];
    const split = line.includes('|') ? line.split('|').map(x=>x.trim()).filter(Boolean) : line.includes('\t') ? line.split('\t').map(x=>x.trim()) : line.includes(',') ? line.split(',').map(x=>x.trim().replace(/^\"|\"$/g,'')) : null;
    if (split && split.length >= 2) {
      const block = [split];
      let j=i+1;
      while(j<rows.length) {
        const next = rows[j].includes('|') ? rows[j].split('|').map(x=>x.trim()).filter(Boolean) : rows[j].includes('\t') ? rows[j].split('\t').map(x=>x.trim()) : rows[j].includes(',') ? rows[j].split(',').map(x=>x.trim().replace(/^\"|\"$/g,'')) : null;
        if (!next || next.length < 2) break;
        block.push(next); j++;
      }
      if (block.length >= 2) {
        const headers = block[0].map((h,k)=>h || 'Column '+(k+1));
        tables.push({ headers, rows: block.slice(1).map(row=>Object.fromEntries(headers.map((h,k)=>[h,row[k] ?? '']))) });
        i=j-1;
      }
    }
  }
  if (!tables.length) {
    const headerIndex = rows.findIndex(line => /description|item|particulars/i.test(line) && /qty|quantity/i.test(line) && /amount|rate|price/i.test(line));
    if (headerIndex >= 0) {
      const headers = rows[headerIndex].split(/\s{2,}/).filter(Boolean);
      const data = [];
      for (const line of rows.slice(headerIndex+1)) {
        const cells = line.split(/\s{2,}/).filter(Boolean);
        if (cells.length >= 2) data.push(Object.fromEntries(headers.map((h,k)=>[h,cells[k] ?? ''])));
        if (data.length >= 100) break;
      }
      if (data.length) tables.push({ headers, rows:data });
    }
  }
  return tables;
}
export function analyzeDocumentText(text, options = {}) {
  const source = String(text || '').slice(0, 2_000_000);
  const detected = detectType(source);
  const fields = Object.fromEntries(Object.entries(FIELD_PATTERNS).map(([key, patterns]) => [key, findField(source, patterns)]));
  if (fields.totalAmount.value) fields.totalAmount.numericValue = numeric(fields.totalAmount.value);
  if (fields.taxAmount.value) fields.taxAmount.numericValue = numeric(fields.taxAmount.value);
  if (fields.subtotal.value) fields.subtotal.numericValue = numeric(fields.subtotal.value);
  if (fields.contractValue.value) fields.contractValue.numericValue = numeric(fields.contractValue.value);
  const tables = extractTables(source);
  const warnings = [];
  if (detected.type === 'unknown') warnings.push({ code:'unknown_document_type', field:'documentType', message:'Document type could not be identified confidently; review the document manually' });
  const required = detected.type === 'invoice' ? ['invoiceNumber','supplierName','invoiceDate','totalAmount'] :
    detected.type === 'purchase_order' ? ['purchaseOrderNumber','supplierName'] :
    detected.type === 'receipt' ? ['receiptNumber','totalAmount'] : [];
  for (const key of required) if (!fields[key].value) warnings.push({ code:'missing_required_field', field:key, message:'Required '+key+' was not confidently extracted' });
  const subtotal=numeric(fields.subtotal.value), tax=numeric(fields.taxAmount.value), total=numeric(fields.totalAmount.value);
  if (subtotal != null && tax != null && total != null && Math.abs(subtotal+tax-total) > Math.max(1, total*0.02))
    warnings.push({ code:'total_mismatch', field:'totalAmount', message:'Subtotal plus tax does not match the extracted total' });
  for (const [key,field] of Object.entries(fields)) if (field.value && field.confidence < 0.8)
    warnings.push({ code:'low_confidence', field:key, message:'Review this extracted value before using it' });
  const reviewRequired = warnings.length > 0 || Object.values(fields).some(f=>f.value && f.confidence < (options.confidenceThreshold ?? 0.8));
  return {
    documentType: detected.type,
    documentTypeScores: detected.scores,
    fields,
    tables,
    lineItems: tables.flatMap(t=>t.rows),
    validation: { valid: warnings.length === 0, reviewRequired, warnings },
    structured: Object.fromEntries(Object.entries(fields).map(([key,field])=>[key,field.value]))
  };
}
