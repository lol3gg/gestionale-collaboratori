import type { ApprovalStatus, Profile, UserRole } from '../types'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isUserRole(value: unknown): value is UserRole {
  return value === 'admin' || value === 'collaboratore'
}

export function isApprovalStatus(value: unknown): value is ApprovalStatus {
  return value === 'pending' || value === 'approved' || value === 'rejected'
}

export function parseProfile(value: unknown): Profile | null {
  if (!isRecord(value)) return null
  const id = value.id
  const fullName = value.full_name
  const email = value.email
  const role = value.role
  const active = value.active
  const createdAt = value.created_at
  const dailyGoal = value.daily_goal
  if (
    typeof id !== 'string' ||
    typeof fullName !== 'string' ||
    typeof email !== 'string' ||
    !isUserRole(role) ||
    typeof active !== 'boolean' ||
    typeof createdAt !== 'string'
  ) {
    return null
  }
  return {
    id,
    full_name: fullName,
    email,
    role,
    active,
    approval_status: isApprovalStatus(value.approval_status) ? value.approval_status : 'approved',
    daily_goal: typeof dailyGoal === 'number' && dailyGoal >= 1 ? dailyGoal : 30,
    created_at: createdAt,
  }
}
