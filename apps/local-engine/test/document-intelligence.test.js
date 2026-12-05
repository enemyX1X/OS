import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeDocumentText } from '../src/document-intelligence.js';

test('classifies an invoice and extracts key commercial fields', () => {
  const result = analyzeDocumentText(`TAX INVOICE
Supplier: Acme Industrial Supplies Ltd
Invoice No: INV-2026-1042
Invoice Date: 04/12/2026
Subtotal: INR 10,000.00
CGST: INR 900.00
Grand Total: INR 10,900.00`);
  assert.equal(result.documentType, 'invoice');
  assert.equal(result.fields.invoiceNumber.value, 'INV-2026-1042');
  assert.equal(result.fields.supplierName.value, 'Acme Industrial Supplies Ltd');
  assert.equal(result.fields.totalAmount.numericValue, 10900);
  assert.equal(result.structured.invoiceNumber, 'INV-2026-1042');
  assert.equal(result.validation.valid, true);
});

test('extracts tabular line items into row objects', () => {
  const result = analyzeDocumentText(`PURCHASE ORDER
PO No: PO-2026-88
Description | Qty | Rate | Amount
Industrial gloves | 10 | 100 | 1000
Safety helmets | 2 | 750 | 1500`);
  assert.equal(result.documentType, 'purchase_order');
  assert.equal(result.lineItems.length, 2);
  assert.equal(result.lineItems[0].Description, 'Industrial gloves');
  assert.equal(result.lineItems[1].Amount, '1500');
});

test('flags missing required values and arithmetic mismatches for review', () => {
  const result = analyzeDocumentText(`INVOICE
Invoice No: INV-12345
Subtotal: 1000
GST: 180
Grand Total: 1250`);
  assert.equal(result.validation.reviewRequired, true);
  assert.ok(result.validation.warnings.some(w => w.code === 'missing_required_field'));
  assert.ok(result.validation.warnings.some(w => w.code === 'total_mismatch'));
});

test('detects receipts, contracts and forms', () => {
  assert.equal(analyzeDocumentText('RECEIPT\nReceipt No: RC-12345\nTotal: 500').documentType, 'receipt');
  assert.equal(analyzeDocumentText('AGREEMENT\nThe parties hereby agree to the following terms and conditions').documentType, 'contract');
  assert.equal(analyzeDocumentText('APPLICATION FORM\nPlease fill all fields').documentType, 'form');
});

test('returns a safe unknown classification for unrecognized text', () => {
  const result = analyzeDocumentText('A plain note with no commercial document markers');
  assert.equal(result.documentType, 'unknown');
  assert.equal(result.validation.valid, false);
  assert.equal(result.validation.reviewRequired, true);
});

test('extracts comma-delimited CSV tables and contract dates', () => {
  const csv = analyzeDocumentText(`Description,Qty,Rate,Amount\nBolts,20,5,100\nNuts,10,3,30`);
  assert.equal(csv.lineItems.length, 2);
  assert.equal(csv.lineItems[0].Description, 'Bolts');
  const contract = analyzeDocumentText(`SERVICE AGREEMENT\nEffective Date: 01/01/2027\nExpiry Date: 31/12/2027\nContract Value: INR 250000`);
  assert.equal(contract.documentType, 'contract');
  assert.equal(contract.fields.effectiveDate.value, '01/01/2027');
  assert.equal(contract.fields.expiryDate.value, '31/12/2027');
  assert.equal(contract.fields.contractValue.numericValue, 250000);
});
