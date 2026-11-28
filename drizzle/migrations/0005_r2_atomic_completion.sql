ALTER TABLE public.r2_uploads ADD COLUMN cleanup_key text;
CREATE FUNCTION public.finish_r2_upload(p_owner uuid, p_key text, p_status text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE item public.r2_uploads;
BEGIN
 IF p_status NOT IN ('complete','aborted','deleted') THEN RAISE EXCEPTION 'Invalid upload status'; END IF;
 PERFORM 1 FROM public.user_r2_configs WHERE user_id=p_owner FOR UPDATE;
 SELECT * INTO item FROM public.r2_uploads WHERE user_id=p_owner AND object_key=p_key FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Upload not found'; END IF;
 IF item.status=p_status THEN RETURN; END IF;
 IF p_status='complete' AND item.status NOT IN ('reserved','uploading') THEN RAISE EXCEPTION 'Invalid transition'; END IF;
 IF p_status='aborted' AND item.status='complete' THEN RAISE EXCEPTION 'Completed upload'; END IF;
 IF p_status='complete' THEN UPDATE public.user_r2_configs SET used_bytes=used_bytes+item.file_size,updated_at=now() WHERE id=item.config_id;
 ELSIF p_status='deleted' AND item.status='complete' THEN UPDATE public.user_r2_configs SET used_bytes=greatest(0,used_bytes-item.file_size),updated_at=now() WHERE id=item.config_id;
 END IF;
 UPDATE public.r2_uploads SET status=p_status WHERE id=item.id;
END $$;
REVOKE ALL ON FUNCTION public.finish_r2_upload(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_r2_upload(uuid,text,text) TO service_role;
CREATE FUNCTION public.register_r2_export(p_owner uuid,p_project uuid,p_clip text,p_key text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.r2_uploads WHERE user_id=p_owner AND object_key=p_key AND project_id=p_project AND clip_id=p_clip AND status='complete') THEN RAISE EXCEPTION 'Export not found'; END IF;
 UPDATE public.clipadas_projects SET r2_exports=jsonb_set(r2_exports,ARRAY[p_clip],to_jsonb(p_key)) WHERE id=p_project AND user_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project not found'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.register_r2_export(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.register_r2_export(uuid,uuid,text,text) TO service_role;