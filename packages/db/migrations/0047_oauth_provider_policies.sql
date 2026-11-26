-- Policies and privileges of the OAuth provider for the studio MCP server (ADR 0057). Hand-written.

-- 1. Identity tables, like the sign-in's: seen only outside a studio's context, by the auth library.
CALL enable_identity_rls('oauth_clients');
--> statement-breakpoint
CALL enable_identity_rls('oauth_resources');
--> statement-breakpoint
CALL enable_identity_rls('oauth_client_resources');
--> statement-breakpoint
CALL enable_identity_rls('oauth_refresh_tokens');
--> statement-breakpoint
CALL enable_identity_rls('oauth_access_tokens');
--> statement-breakpoint
CALL enable_identity_rls('oauth_consents');
--> statement-breakpoint
CALL enable_identity_rls('oauth_client_assertions');
--> statement-breakpoint
CALL enable_identity_rls('jwks');
--> statement-breakpoint
CALL enable_identity_rls('oauth_studio_choices');
--> statement-breakpoint

-- 2. The library creates, reads, rotates and removes them as it needs, as with sessions.
GRANT SELECT, INSERT, UPDATE, DELETE ON oauth_clients, oauth_resources, oauth_client_resources,
  oauth_refresh_tokens, oauth_access_tokens, oauth_consents, oauth_client_assertions, jwks,
  oauth_studio_choices TO app_user;
