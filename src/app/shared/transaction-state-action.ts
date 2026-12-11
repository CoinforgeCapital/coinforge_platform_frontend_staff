import { STAFF_PERMISSIONS, STAFF_ROLES } from '../core/staff-permissions';
import type { SettableTransactionState, StaffRole } from '../services/api.service';

export function getTransactionStateAction(
  state: unknown,
  role: StaffRole | null,
): { target: SettableTransactionState; label: string } | null {
  if (!STAFF_PERMISSIONS.transactionStateChange.some((allowed) => allowed === role)) return null;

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

export function isTransactionStateConflict(error: unknown): boolean {
  const response = error as { status?: number; error?: { code?: string } } | undefined;
  return response?.status === 409 && response.error?.code === 'transaction_state_conflict';
}
