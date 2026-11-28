CREATE TABLE public.user_r2_configs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL UNIQUE,
 account_id text NOT NULL,
 bucket_name text NOT NULL,
 access_key_id text NOT NULL,
 encrypted_secret_key text NOT NULL,
 used_bytes bigint NOT NULL DEFAULT 0,
 is_connected boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT (id, user_id, account_id, bucket_name, used_bytes, is_connected, updated_at) ON public.user_r2_configs TO authenticated;
GRANT ALL ON public.user_r2_configs TO service_role;
ALTER TABLE public.user_r2_configs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner reads safe R2 configuration" ON public.user_r2_configs FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
COMMENT ON TABLE public.user_r2_configs IS 'Per-user BYO R2 settings. Plain user UUID follows managed Cloud identity boundaries. Secret and credential mutations are server-only.';