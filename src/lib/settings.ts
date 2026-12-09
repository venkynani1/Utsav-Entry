import type { Queryable } from './db';

export interface Settings {
  event_name: string;
  checkin_open: boolean;
  volunteer_pin_set: boolean;
  volunteer_version: number;
  admin_version: number;
}

export async function getSettings(db: Queryable): Promise<Settings> {
  const { rows } = await db.query(
    `select event_name, checkin_open, volunteer_pin_hash is not null as volunteer_pin_set, volunteer_version, admin_version from settings where id = 1`,
  );
  return rows[0] as Settings;
}
