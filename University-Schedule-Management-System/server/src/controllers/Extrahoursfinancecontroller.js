import mongoose from 'mongoose';
import { reconcileRequestCancellation } from '../services/reversalService.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import { ExtraHoursFinancialRecord } from '../models/ExtraHoursFinancialRecord.js';
import { validateFinanceQuery, buildFinanceFilter, toFinanceDto, toFinanceCsv } from '../utils/financeFilters.js';

async function findMatching(query) {
  const { value, error } = validateFinanceQuery(query);
  if (error) return { error };
  const records = await ExtraHoursFinancialRecord.find(buildFinanceFilter(value)).sort({ date: -1, _id: -1 }).lean();
  return { records: records.map((r) => toFinanceDto(r)), value };
}

// Req 98 (list) + 99 (search) + 100 (filter): GET /api/extra-hours-finance
export async function listRecords(req, res, next) {
  try {
    const { records, error } = await findMatching(req.query);
    if (error) return res.status(400).json({ message: error });
    const total = records.reduce((sum, r) => sum + r.amount, 0);
    res.json({
      count: records.length,
      totalAmount: Math.round(total * 100) / 100,
      records,
      ...(records.length === 0 ? { message: 'No financial records match your search or filters.' } : {})
    });
  } catch (err) {
    next(err);
  }
}

// Req 101 (details): GET /api/extra-hours-finance/:id
export async function getRecord(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid record id' });
    let record = await ExtraHoursFinancialRecord.findById(req.params.id).lean();
    if (!record) return res.status(404).json({ message: 'Financial record not found' });
    record = await reconcileRequestCancellation(record);
    const request = mongoose.isValidObjectId(record.requestId)
      ? await ExtraHoursRequest.findOne({ _id: record.requestId, student: record.student }).lean() : null;
    res.json({ record: { ...toFinanceDto(record, { detailed: true }), requestDecision: request?.decision || null } });
  } catch (err) {
    next(err);
  }
}

// Req 127 (export filtered records): GET /api/extra-hours-finance/export?<same filters>
export async function exportRecords(req, res, next) {
  try {
    const { records, error } = await findMatching(req.query);
    if (error) return res.status(400).json({ message: error });
    if (!records.length) {
      return res.status(404).json({ message: 'No financial records match the current filters, so there is nothing to export.' });
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="extra-hours-financial-records.csv"');
    res.send(toFinanceCsv(records));
  } catch (err) {
    next(err);
  }
}