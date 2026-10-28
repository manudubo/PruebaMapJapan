/**
 * Trip budget endpoints (BUDGET-01), owner only. A separate file so the shared client stays untouched; it
 * reuses the client's request(): auth header, 401 handling, ApiError with validation issues.
 */

import { request } from './client';
import type { BudgetExpense, BudgetRate } from '@/modules/budgetSummary';

export interface BudgetState {
  /** null until the owner picks the trip's main currency. */
  base_currency: string | null;
  rates: BudgetRate[];
}

export type ExpenseInput = Omit<BudgetExpense, 'id'>;

export interface BudgetApi {
  getBudget(tripId: string): Promise<BudgetState>;
  setBaseCurrency(tripId: string, currency: string): Promise<BudgetState>;
  setRate(tripId: string, currency: string, rateE8: number, asOf: string): Promise<BudgetRate>;
  deleteRate(tripId: string, currency: string): Promise<void>;
  listExpenses(tripId: string): Promise<BudgetExpense[]>;
  createExpense(tripId: string, data: ExpenseInput): Promise<BudgetExpense>;
  updateExpense(tripId: string, id: number, data: Partial<ExpenseInput>): Promise<BudgetExpense>;
  deleteExpense(tripId: string, id: number): Promise<void>;
}

const t = (tripId: string) => `/trips/${encodeURIComponent(tripId)}`;

export const realBudgetApi: BudgetApi = {
  getBudget: (tripId) => request<BudgetState>(`${t(tripId)}/budget`),
  setBaseCurrency: (tripId, currency) =>
    request<BudgetState>(`${t(tripId)}/budget`, { method: 'PUT', body: { base_currency: currency } }),
  setRate: (tripId, currency, rateE8, asOf) =>
    request<BudgetRate>(`${t(tripId)}/budget/rates/${encodeURIComponent(currency)}`, {
      method: 'PUT',
      body: { rate_e8: rateE8, as_of: asOf },
    }),
  deleteRate: (tripId, currency) =>
    request<void>(`${t(tripId)}/budget/rates/${encodeURIComponent(currency)}`, { method: 'DELETE' }),
  listExpenses: (tripId) => request<BudgetExpense[]>(`${t(tripId)}/expenses`),
  createExpense: (tripId, data) => request<BudgetExpense>(`${t(tripId)}/expenses`, { method: 'POST', body: data }),
  updateExpense: (tripId, id, data) => request<BudgetExpense>(`${t(tripId)}/expenses/${id}`, { method: 'PATCH', body: data }),
  deleteExpense: (tripId, id) => request<void>(`${t(tripId)}/expenses/${id}`, { method: 'DELETE' }),
};
