import test from 'node:test';
import assert from 'node:assert/strict';
import { compareInvoiceToPurchaseOrder } from '../src/invoice-matching.js';

const field = (value, numericValue = null) => ({ value, numericValue, confidence: 0.95, status: value == null ? 'missing' : 'found' });
const doc = (documentType, fields, lineItems = []) => ({
  documentType,
  fields: Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, field(value, typeof value === 'number' ? value : null)])),
  lineItems,
  validation: { reviewRequired: false, warnings: [] }
});
const invoice = () => doc('invoice', {
  invoiceNumber: 'INV-1001', purchaseOrderNumber: 'PO-77', supplierName: 'Northwind Ltd',
  subtotal: 1000, taxAmount: 180, totalAmount: 1180
}, [{ Description: 'Industrial bolts', Qty: '10', Rate: '100', Amount: '1000' }]);
const purchaseOrder = () => doc('purchase_order', {
  purchaseOrderNumber: 'PO-77', supplierName: 'Northwind Ltd',
  subtotal: 1000, taxAmount: 180, totalAmount: 1180
}, [{ Item: 'Industrial bolts', Quantity: '10', UnitPrice: '100', Amount: '1000' }]);

test('matches supplier, PO reference, totals and line items', () => {
  const result = compareInvoiceToPurchaseOrder(invoice(), purchaseOrder());
  assert.equal(result.status, 'matched');
  assert.equal(result.validation.reviewRequired, false);
  assert.equal(result.lineItemComparisons[0].status, 'match');
});

test('flags supplier and purchase order reference mismatches', () => {
  const po = purchaseOrder();
  po.fields.supplierName.value = 'Contoso';
  po.fields.purchaseOrderNumber.value = 'PO-88';
  const result = compareInvoiceToPurchaseOrder(invoice(), po);
  assert.equal(result.status, 'mismatch');
  assert.ok(result.validation.warnings.some(item => item.code === 'supplier_mismatch'));
  assert.ok(result.validation.warnings.some(item => item.code === 'po_reference_mismatch'));
});

test('flags quantity, rate and amount differences on line items', () => {
  const po = purchaseOrder();
  po.lineItems[0].Quantity = '12';
  po.lineItems[0].UnitPrice = '110';
  const result = compareInvoiceToPurchaseOrder(invoice(), po);
  assert.equal(result.lineItemComparisons[0].status, 'mismatch');
  assert.ok(result.validation.warnings.some(item => item.code === 'line_item_value_mismatch'));
});

test('flags tax and total discrepancies', () => {
  const po = purchaseOrder();
  po.fields.taxAmount.value = '150'; po.fields.taxAmount.numericValue = 150;
  po.fields.totalAmount.value = '1150'; po.fields.totalAmount.numericValue = 1150;
  const result = compareInvoiceToPurchaseOrder(invoice(), po);
  assert.ok(result.validation.warnings.some(item => item.field === 'taxAmount'));
  assert.ok(result.validation.warnings.some(item => item.field === 'totalAmount'));
});

test('detects an already registered invoice number', () => {
  const result = compareInvoiceToPurchaseOrder(invoice(), purchaseOrder(), { existingInvoiceNumbers: ['inv-1001'] });
  assert.equal(result.duplicate, true);
  assert.ok(result.validation.warnings.some(item => item.code === 'duplicate_invoice'));
});

test('requires review when key values or line item tables are missing', () => {
  const po = doc('purchase_order', { supplierName: 'Northwind Ltd' });
  const result = compareInvoiceToPurchaseOrder(invoice(), po);
  assert.equal(result.validation.reviewRequired, true);
  assert.ok(result.validation.warnings.some(item => item.code === 'missing_po_reference'));
  assert.ok(result.validation.warnings.some(item => item.code === 'missing_line_items'));
});
