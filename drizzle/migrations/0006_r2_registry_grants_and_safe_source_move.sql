REVOKE ALL ON public.r2_uploads FROM anon, authenticated;
GRANT SELECT ON public.r2_uploads TO authenticated;
GRANT ALL ON public.r2_uploads TO service_role;
CREATE FUNCTION public.move_r2_source(p_owner uuid,p_project uuid,p_new_key text,p_old_key text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.r2_uploads WHERE user_id=p_owner AND object_key=p_new_key AND project_id=p_project AND purpose='source' AND status='complete') THEN RAISE EXCEPTION 'Private source not found'; END IF;
 UPDATE public.clipadas_projects SET video_path=p_new_key WHERE id=p_project AND user_id=p_owner AND video_storage='r2' AND video_path IN (p_old_key,p_new_key);
 IF NOT FOUND THEN RAISE EXCEPTION 'Project source changed'; END IF;
 UPDATE public.r2_uploads SET cleanup_key=p_old_key WHERE object_key=p_new_key AND user_id=p_owner;
END $$;
REVOKE ALL ON FUNCTION public.move_r2_source(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.move_r2_source(uuid,uuid,text,text) TO service_role;