const FIELD_ALIASES = {
  description: ['description', 'item', 'item description', 'particulars', 'product', 'product name', 'service', 'sku', 'code'],
  quantity: ['quantity', 'qty', 'units', 'ordered quantity'],
  unitPrice: ['unit price', 'rate', 'price', 'unit rate', 'per unit', 'cost'],
  amount: ['amount', 'line total', 'total', 'net amount', 'value', 'line amount']
};

const text = value => String(value ?? '').trim();
const key = value => text(value).toLowerCase().replace(/[^a-z0-9]+/g, '');
const numeric = value => {
  if (value == null || value === '') return null;
  const parsed = Number(String(value).replace(/,/g, '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
};
const fieldValue = (analysis, name) => analysis?.fields?.[name]?.value ?? null;
const fieldNumber = (analysis, name) => {
  const field = analysis?.fields?.[name];
  return field?.numericValue ?? numeric(field?.value);
};
const findColumn = (row, aliases) => {
  if (!row || typeof row !== 'object') return null;
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const match = entries.find(([column]) => key(column) === key(alias));
    if (match) return match[1];
  }
  return null;
};
function normalizeLineItems(analysis) {
  return (Array.isArray(analysis?.lineItems) ? analysis.lineItems : []).map((row, index) => ({
    row: index + 1,
    description: text(findColumn(row, FIELD_ALIASES.description)),
    quantity: numeric(findColumn(row, FIELD_ALIASES.quantity)),
    unitPrice: numeric(findColumn(row, FIELD_ALIASES.unitPrice)),
    amount: numeric(findColumn(row, FIELD_ALIASES.amount))
  })).filter(item => item.description || item.quantity != null || item.unitPrice != null || item.amount != null);
}
function compareNumber(label, invoiceValue, poValue, tolerance, checks, warnings) {
  if (invoiceValue == null || poValue == null) {
    warnings.push({ code: 'missing_comparison_value', field: label, message: 'Could not compare ' + label + ' because one document is missing this value' });
    checks.push({ field: label, status: 'review', invoice: invoiceValue, purchaseOrder: poValue, difference: null });
    return;
  }
  const difference = invoiceValue - poValue;
  const matched = Math.abs(difference) <= tolerance;
  checks.push({ field: label, status: matched ? 'match' : 'mismatch', invoice: invoiceValue, purchaseOrder: poValue, difference });
  if (!matched) warnings.push({ code: 'amount_mismatch', field: label, message: label + ' differs between invoice and purchase order' });
}
export function compareInvoiceToPurchaseOrder(invoice, purchaseOrder, options = {}) {
  const checks = [], warnings = [];
  if (invoice?.documentType !== 'invoice') warnings.push({ code: 'wrong_invoice_type', field: 'invoice', message: 'The selected invoice document was not classified as an invoice' });
  if (purchaseOrder?.documentType !== 'purchase_order') warnings.push({ code: 'wrong_purchase_order_type', field: 'purchaseOrder', message: 'The selected purchase order was not classified as a purchase order' });

  const invoiceNumber = fieldValue(invoice, 'invoiceNumber');
  const poNumber = fieldValue(purchaseOrder, 'purchaseOrderNumber');
  const invoicePoNumber = fieldValue(invoice, 'purchaseOrderNumber');
  const supplierInvoice = fieldValue(invoice, 'supplierName');
  const supplierPo = fieldValue(purchaseOrder, 'supplierName');

  if (supplierInvoice && supplierPo) {
    const matched = key(supplierInvoice) === key(supplierPo);
    checks.push({ field: 'supplierName', status: matched ? 'match' : 'mismatch', invoice: supplierInvoice, purchaseOrder: supplierPo });
    if (!matched) warnings.push({ code: 'supplier_mismatch', field: 'supplierName', message: 'Supplier names do not match' });
  } else {
    checks.push({ field: 'supplierName', status: 'review', invoice: supplierInvoice, purchaseOrder: supplierPo });
    warnings.push({ code: 'missing_supplier', field: 'supplierName', message: 'Supplier could not be verified across both documents' });
  }

  if (invoicePoNumber && poNumber) {
    const matched = key(invoicePoNumber) === key(poNumber);
    checks.push({ field: 'purchaseOrderNumber', status: matched ? 'match' : 'mismatch', invoice: invoicePoNumber, purchaseOrder: poNumber });
    if (!matched) warnings.push({ code: 'po_reference_mismatch', field: 'purchaseOrderNumber', message: 'Invoice purchase order reference does not match the selected purchase order' });
  } else {
    checks.push({ field: 'purchaseOrderNumber', status: 'review', invoice: invoicePoNumber, purchaseOrder: poNumber });
    warnings.push({ code: 'missing_po_reference', field: 'purchaseOrderNumber', message: 'Purchase order reference is missing from one or both documents' });
  }

  compareNumber('subtotal', fieldNumber(invoice, 'subtotal'), fieldNumber(purchaseOrder, 'subtotal'), options.amountTolerance ?? 0.01, checks, warnings);
  compareNumber('taxAmount', fieldNumber(invoice, 'taxAmount'), fieldNumber(purchaseOrder, 'taxAmount'), options.amountTolerance ?? 0.01, checks, warnings);
  compareNumber('totalAmount', fieldNumber(invoice, 'totalAmount'), fieldNumber(purchaseOrder, 'totalAmount'), options.amountTolerance ?? 0.01, checks, warnings);

  const invoiceItems = normalizeLineItems(invoice);
  const poItems = normalizeLineItems(purchaseOrder);
  const lineItemComparisons = [];
  if (!invoiceItems.length || !poItems.length) {
    warnings.push({ code: 'missing_line_items', field: 'lineItems', message: 'Line items could not be compared because one document has no readable item table' });
  } else {
    const used = new Set();
    for (const item of invoiceItems) {
      const normalizedDescription = key(item.description);
      let matchIndex = poItems.findIndex((candidate, index) => !used.has(index) && normalizedDescription && key(candidate.description) === normalizedDescription);
      if (matchIndex < 0 && invoiceItems.length === 1 && poItems.length === 1) matchIndex = 0;
      if (matchIndex < 0) {
        lineItemComparisons.push({ invoice: item, purchaseOrder: null, status: 'missing_from_purchase_order' });
        warnings.push({ code: 'line_item_missing', field: 'lineItems', message: 'Invoice item "' + (item.description || ('row ' + item.row)) + '" was not found on the purchase order' });
        continue;
      }
      used.add(matchIndex);
      const poItem = poItems[matchIndex];
      const differences = [];
      for (const field of ['quantity', 'unitPrice', 'amount']) {
        if (item[field] != null && poItem[field] != null && Math.abs(item[field] - poItem[field]) > (options.amountTolerance ?? 0.01)) differences.push(field);
      }
      const status = differences.length ? 'mismatch' : (['quantity', 'unitPrice', 'amount'].some(field => item[field] == null || poItem[field] == null) ? 'review' : 'match');
      lineItemComparisons.push({ invoice: item, purchaseOrder: poItem, status, differences });
      if (status === 'mismatch') warnings.push({ code: 'line_item_value_mismatch', field: 'lineItems', message: 'Quantity, rate or amount differs for "' + item.description + '"' });
      if (status === 'review') warnings.push({ code: 'line_item_incomplete', field: 'lineItems', message: 'Some quantity, rate or amount values are missing for "' + item.description + '"' });
    }
    poItems.forEach((item, index) => {
      if (!used.has(index)) {
        lineItemComparisons.push({ invoice: null, purchaseOrder: item, status: 'extra_on_purchase_order' });
        warnings.push({ code: 'extra_po_line_item', field: 'lineItems', message: 'Purchase order item "' + (item.description || ('row ' + item.row)) + '" is not present on the invoice' });
      }
    });
  }

  const duplicate = Boolean(invoiceNumber && (options.existingInvoiceNumbers || []).some(value => key(value) === key(invoiceNumber)));
  if (duplicate) warnings.push({ code: 'duplicate_invoice', field: 'invoiceNumber', message: 'This supplier invoice number is already present in the local invoice register' });

  const mismatchCount = checks.filter(check => check.status === 'mismatch').length + lineItemComparisons.filter(item => item.status === 'mismatch' || item.status === 'missing_from_purchase_order' || item.status === 'extra_on_purchase_order').length;
  const reviewRequired = warnings.length > 0 || invoice?.validation?.reviewRequired || purchaseOrder?.validation?.reviewRequired;
  return {
    status: mismatchCount ? 'mismatch' : reviewRequired ? 'review' : 'matched',
    invoiceNumber,
    purchaseOrderNumber: poNumber,
    supplier: supplierInvoice || supplierPo,
    checks,
    lineItemComparisons,
    totals: {
      invoiceSubtotal: fieldNumber(invoice, 'subtotal'),
      purchaseOrderSubtotal: fieldNumber(purchaseOrder, 'subtotal'),
      invoiceTax: fieldNumber(invoice, 'taxAmount'),
      purchaseOrderTax: fieldNumber(purchaseOrder, 'taxAmount'),
      invoiceTotal: fieldNumber(invoice, 'totalAmount'),
      purchaseOrderTotal: fieldNumber(purchaseOrder, 'totalAmount')
    },
    duplicate,
    validation: { valid: warnings.length === 0, reviewRequired: Boolean(reviewRequired), warnings },
    summary: mismatchCount ? mismatchCount + ' discrepancy group(s) found' : reviewRequired ? 'Manual review required before downstream use' : 'Invoice matches the purchase order'
  };
}
