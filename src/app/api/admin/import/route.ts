import { route, json } from '@/lib/http';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { UeError } from '@/lib/errors';
import { MAX_BYTES, applyImport, diffWithDatabase, parseFile, planImport } from '@/lib/services/import';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * multipart/form-data: file + mode=preview|commit (+ skip_errors=1).
 * Preview never writes. Commit re-parses the same file (stateless) and refuses if there are
 * errors unless the organizer chose to skip those rows.
 */
export const POST = route(async (req) => {
  await requireAdmin(db());
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > MAX_BYTES + 100_000) throw new UeError('INVALID_INPUT', 'File is larger than 10 MB');
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!form || !(file instanceof File)) throw new UeError('INVALID_INPUT', 'Choose a file to upload');
  const mode = form.get('mode') === 'commit' ? 'commit' : 'preview';
  const sheet = await parseFile(Buffer.from(await file.arrayBuffer()), file.name);
  const plan = planImport(sheet);
  const errors = plan.issues.filter((i) => i.severity === 'error');
  const diff = await diffWithDatabase(db(), plan.rows);
  if (mode === 'preview') {
    return json({
      total: plan.total, valid: plan.rows.length, registered_yes: plan.rows.filter((r) => r.registered).length,
      errors: errors.length, warnings: plan.issues.length - errors.length,
      issues: plan.issues.slice(0, 300), sample: plan.rows.slice(0, 15), diff,
    });
  }
  if (errors.length && form.get('skip_errors') !== '1') {
    throw new UeError('INVALID_INPUT', `${errors.length} row(s) have errors. Fix them, or choose to skip those rows.`);
  }
  if (plan.rows.length === 0) throw new UeError('INVALID_INPUT', 'No valid rows to save');
  const r = await applyImport(db(), plan.rows, file.name);
  return json({ ok: true, saved: plan.rows.length, written: r.written, skipped: errors.length, diff });
});
