-- Event branding: Mavericks Utsav 2026
alter table settings alter column event_name set default 'Mavericks Utsav 2026';
update settings set event_name = 'Mavericks Utsav 2026' where event_name in ('Utsav', 'Utsav 2026');
