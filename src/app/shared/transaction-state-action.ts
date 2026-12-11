import { STAFF_PERMISSIONS, STAFF_ROLES } from '../core/staff-permissions';
import type { SettableTransactionState, StaffRole } from '../services/api.service';

export function getTransactionStateAction(
  state: unknown,
  role: StaffRole | null,
): { target: Exclude<SettableTransactionState, 'cancelled'>; label: string } | null {
  if (!canManageTransaction(role)) return null;

  switch (state) {
    case 'pending':
      return role === STAFF_ROLES.admin
        ? { target: 'payment_received', label: 'Confirm payment' }
        : null;
    case 'payment_received':
      return { target: 'in_progress', label: 'Start processing' };
    case 'in_progress':
      return { target: 'completed', label: 'Complete transaction' };
    default:
      return null;
  }
}

export function canCancelTransaction(state: unknown, role: StaffRole | null): boolean {
  return canManageTransaction(role)
    && (state === 'pending' || state === 'payment_received' || state === 'in_progress');
}

function canManageTransaction(role: StaffRole | null): boolean {
  return STAFF_PERMISSIONS.transactionStateChange.some((allowed) => allowed === role);
}

export const TRANSACTION_CANCEL_CONFIRMATION =
  'Cancel this order permanently? Any payment already received must be handled separately.';

export function isTransactionStateConflict(error: unknown): boolean {
  const response = error as { status?: number; error?: { code?: string } } | undefined;
  return response?.status === 409 && response.error?.code === 'transaction_state_conflict';
}
