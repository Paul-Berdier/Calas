-- One atomic statement, including when invoked outside the Drizzle transaction.
-- Only permit an explicitly requested new scope; never change any existing grant.
DO $calas_conference_scope$
BEGIN
  ALTER TABLE "agent_tokens"
    DROP CONSTRAINT "agent_tokens_scopes",
    ADD CONSTRAINT "agent_tokens_scopes" CHECK ("agent_tokens"."scopes" <@ ARRAY['read', 'draft', 'publish', 'outreach', 'send', 'users', 'conferences']::text[] AND 'read' = ANY("agent_tokens"."scopes"));
  ALTER TABLE "oauth_grants"
    DROP CONSTRAINT "oauth_grants_scope",
    ADD CONSTRAINT "oauth_grants_scope" CHECK ("oauth_grants"."scopes" <@ ARRAY['read','draft','publish','outreach','send','users','conferences']::text[] AND 'read'=ANY("oauth_grants"."scopes"));
END
$calas_conference_scope$;
