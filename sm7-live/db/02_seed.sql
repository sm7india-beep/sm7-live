-- SM7 Live — seed data
-- Fixed IDs so the demo scorer and overlay pages can reference them directly.
-- In production these come from auth + subdomain routing, not hardcoded.

INSERT INTO tenants (id, slug, name) VALUES
  ('11111111-1111-1111-1111-111111111111', 'srikakulam-sunrisers', 'Srikakulam Sunrisers');

INSERT INTO matches (id, tenant_id, name, team_a, team_b, batting_first, status) VALUES
  ('22222222-2222-2222-2222-222222222222',
   '11111111-1111-1111-1111-111111111111',
   'PBL 2026 — Match 1',
   'Sunrisers', 'Warriors',
   'Sunrisers',
   'live');
