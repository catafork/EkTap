/** What a signed-in user may do. Each user has exactly one role. */
export const ROLES = ['PASSENGER', 'OWNER', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
