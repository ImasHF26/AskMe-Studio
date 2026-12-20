import { randomBytes } from 'node:crypto';

export function newId(prefix: string) {
  return `${prefix}_${Date.now()}_${randomBytes(6).toString('hex')}`;
}
