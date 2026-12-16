-- Shop logo, printed at the top of every bill (KARVEX and KARVEX Shop).
-- Stored with the business as a small image data URL: the app shrinks the picture before saving,
-- so no file storage is needed and the print window shows it without fetching anything.
-- Only PNG, JPEG and WebP are accepted: SVG can carry scripts.

alter table public.businesses add column logo text not null default '';

alter table public.businesses add constraint businesses_logo_valid check (
  logo = ''
  or (char_length(logo) <= 300000 and logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$')
);

-- Owners change it like the other business details (the businesses_update policy allows owners only).
grant update (logo) on public.businesses to authenticated;
