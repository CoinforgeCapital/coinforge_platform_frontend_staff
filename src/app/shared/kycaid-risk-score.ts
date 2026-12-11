const REVIEW_RISK_SCORE_PERCENT = 60;
const HIGH_RISK_SCORE_PERCENT = 75;

export interface KycaidRiskLegendItem {
  label: string;
  description: string;
  badgeClass: string;
}

export const KYCAID_RISK_LEGEND_ITEMS: readonly KycaidRiskLegendItem[] = [
  {
    label: 'Low risk',
    description: '0% - 59%',
    badgeClass: 'cf-badge cf-badge--success',
  },
  {
    label: 'Review',
    description: '60% - 74%',
    badgeClass: 'cf-badge cf-badge--warning',
  },
  {
    label: 'High risk',
    description: '75% - 100%',
    badgeClass: 'cf-badge cf-badge--danger',
  },
  {
    label: 'Critical flag',
    description: 'Blacklist or critical signal means high risk regardless of score',
    badgeClass: 'cf-badge cf-badge--danger',
  },
];

function parseKycaidRiskScore(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;

  const numeric = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(numeric) || numeric < 0) return null;

  return numeric <= 1 ? numeric * 100 : numeric;
}

function formatPercent(value: number): string {
  const fixed = value.toFixed(2).replace(/\.?0+$/, '');
  return `${fixed}%`;
}

export function formatKycaidRiskScorePercent(value: string | number | null | undefined): string {
  const percent = parseKycaidRiskScore(value);
  return percent === null ? '-' : formatPercent(percent);
}

export function hasKycaidRiskScore(value: string | number | null | undefined): boolean {
  return parseKycaidRiskScore(value) !== null;
}

export function kycaidRiskScoreBadgeLabel(
  value: string | number | null | undefined,
  state?: string | null,
): string {
  const normalizedState = String(state ?? '').toLowerCase();
  if (normalizedState === 'high_risk') return 'High risk';
  if (normalizedState === 'review') return 'Review';
  if (normalizedState === 'clear') return 'Low risk';
  if (normalizedState === 'failed') return 'Failed';
  if (normalizedState === 'pending') return 'Pending';

  const percent = parseKycaidRiskScore(value);
  if (percent === null) return 'No score';
  if (percent >= HIGH_RISK_SCORE_PERCENT) return 'High risk';
  if (percent >= REVIEW_RISK_SCORE_PERCENT) return 'Review';
  return 'Low risk';
}

export function kycaidRiskScoreBadgeClass(
  value: string | number | null | undefined,
  state?: string | null,
): string {
  const label = kycaidRiskScoreBadgeLabel(value, state);
  if (label === 'High risk' || label === 'Failed') return 'cf-badge cf-badge--danger';
  if (label === 'Review' || label === 'Pending') return 'cf-badge cf-badge--warning';
  if (label === 'Low risk') return 'cf-badge cf-badge--success';
  return 'cf-badge cf-badge--neutral';
}
