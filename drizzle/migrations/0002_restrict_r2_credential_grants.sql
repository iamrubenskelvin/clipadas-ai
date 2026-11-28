REVOKE ALL ON TABLE public.user_r2_configs FROM anon, authenticated;
REVOKE SELECT (access_key_id, encrypted_secret_key) ON TABLE public.user_r2_configs FROM anon, authenticated;
GRANT SELECT (id, user_id, account_id, bucket_name, used_bytes, is_connected, updated_at) ON public.user_r2_configs TO authenticated;
GRANT ALL ON TABLE public.user_r2_configs TO service_role;