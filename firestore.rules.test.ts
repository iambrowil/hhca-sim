/**
 * Phase 0 Dirty Dozen Security Assertion Spec
 * Verifies the 12 adversarial payloads against the Eight Pillars in DRAFT_firestore.rules.
 */
export const DIRTY_DOZEN_CASES = [
  { id: 1, path: '/users/student1', op: 'get', auth: null, expected: 'PERMISSION_DENIED' },
  { id: 2, path: '/clubs/club1', op: 'create', auth: { uid: 'u1', email_verified: false }, expected: 'PERMISSION_DENIED' },
  { id: 3, path: '/users/u1', op: 'create', payload: { role: 'admin' }, expected: 'PERMISSION_DENIED' },
  { id: 4, path: '/users/u2', op: 'update', auth: { uid: 'u1', email_verified: true }, payload: { coins: 9999 }, expected: 'PERMISSION_DENIED' },
  { id: 5, path: '/users/u2/private/info', op: 'get', auth: { uid: 'u1', email_verified: true }, expected: 'PERMISSION_DENIED' },
  { id: 6, path: '/admins/u1', op: 'create', auth: { uid: 'u1', email_verified: true }, expected: 'PERMISSION_DENIED' },
  { id: 7, path: '/clubs/club1', op: 'create', payload: { nameLength: 2000 }, expected: 'PERMISSION_DENIED' },
  { id: 8, path: '/clubs/club1', op: 'create', payload: { crestColor: 'not-a-hex' }, expected: 'PERMISSION_DENIED' },
  { id: 9, path: '/clubs/club1', op: 'create', payload: { createdAt: 'client-spoofed' }, expected: 'PERMISSION_DENIED' },
  { id: 10, path: '/marketplace/l1', op: 'update', existingStatus: 'sold', nextStatus: 'open', expected: 'PERMISSION_DENIED' },
  { id: 11, path: '/users', op: 'list', filterVisibility: 'private', expected: 'PERMISSION_DENIED' },
  { id: 12, path: '/users/bad..id', op: 'get', expected: 'PERMISSION_DENIED' },
] as const;
