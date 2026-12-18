-- Separate PIN for the manual-entry gate page (/gate-manual). Changing it signs out only manual-entry phones.
alter table settings add column if not exists manual_pin_hash text;
alter table settings add column if not exists manual_version int not null default 1;
