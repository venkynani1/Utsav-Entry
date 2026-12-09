import { randomBytes } from 'node:crypto';
process.env.UE_SECRET ??= randomBytes(32).toString('base64');
process.env.UE_ADMIN_PASSWORD ??= 'test-admin-password-123';
