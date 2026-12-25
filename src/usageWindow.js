'use strict';

function clampPercent(value) {
  if (value === null || value === undefined || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : null;
}

function windowValue(label, usedPercent, resetsAt, windowMinutes = 0) {
  const used = clampPercent(usedPercent);
  if (used === null) return null;
  const resetDate = resetsAt
    ? new Date(Number(resetsAt) < 10_000_000_000 ? Number(resetsAt) * 1000 : resetsAt)
    : null;
  return {
    label,
    usedPercent: used,
    remainingPercent: Math.max(0, 100 - used),
    resetsAt: resetDate && Number.isFinite(resetDate.getTime()) ? resetDate.toISOString() : '',
    windowMinutes: Number(windowMinutes || 0),
  };
}

module.exports = { clampPercent, windowValue };
