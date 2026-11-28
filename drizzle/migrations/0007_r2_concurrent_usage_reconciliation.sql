CREATE FUNCTION public.reconcile_r2_usage(p_owner uuid,p_observed bigint,p_before timestamptz) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE cfg public.user_r2_configs;
BEGIN
 IF p_observed < 0 THEN RAISE EXCEPTION 'Invalid usage'; END IF;
 SELECT * INTO cfg FROM public.user_r2_configs WHERE user_id=p_owner AND is_connected FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'R2 disconnected'; END IF;
 UPDATE public.user_r2_configs SET used_bytes=CASE WHEN updated_at=p_before THEN p_observed ELSE greatest(used_bytes,p_observed) END,updated_at=now() WHERE id=cfg.id;
END $$;
REVOKE ALL ON FUNCTION public.reconcile_r2_usage(uuid,bigint,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_r2_usage(uuid,bigint,timestamptz) TO service_role;