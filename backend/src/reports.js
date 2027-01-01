import { AppError } from './logic.js';

const columns = [
  'Reference', 'Created at', 'Member', 'Phone', 'Direction', 'Status',
  'Payment network', 'Cycle', 'Contribution month(s)', 'Contribution FCFA', 'MeSomb fee FCFA',
  'Late days', 'Late fine FCFA', 'Total amount FCFA', 'Note',
];

export function reportDateRange(fromValue, toValue) {
  const parse = (value, label) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new AppError(400, `${label} date must use YYYY-MM-DD`);
    }
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      throw new AppError(400, `Enter a valid ${label.toLowerCase()} date`);
    }
    return date;
  };

  const from = parse(fromValue, 'From');
  const to = parse(toValue, 'To');
  if (from > to) throw new AppError(400, 'From date must be on or before the to date');
  to.setUTCDate(to.getUTCDate() + 1);
  return { createdAt: { $gte: from, $lt: to } };
}

export function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function paymentCsv(payment) {
  return [
    payment.reference,
    payment.createdAt?.toISOString(),
    payment.user?.name,
    payment.user?.phone,
    payment.direction,
    payment.status,
    payment.service,
    payment.cycle?.name,
    payment.rounds?.join('; ') || payment.round,
    payment.contributionAmount ?? (payment.direction === 'in' ? payment.amount : ''),
    payment.serviceFee || 0,
    payment.lateDays || 0,
    payment.lateFee || 0,
    payment.amount,
    payment.note,
  ].map(csvCell).join(',');
}

export const paymentCsvHeader = columns.map(csvCell).join(',');
