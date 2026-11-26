-- Privileges of the site's footer (ADR 0062). Hand-written.

-- The studio changes what the foot of its pages says, by an approved proposal.
GRANT UPDATE (footer) ON site_settings TO app_user;
