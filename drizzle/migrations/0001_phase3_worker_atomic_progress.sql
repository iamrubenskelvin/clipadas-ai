ALTER TABLE public.clipadas_projects ADD COLUMN live_ended_at timestamptz;
CREATE FUNCTION public.save_processing_analysis(p_job uuid,p_owner uuid,p_lease uuid,p_revision integer,p_cues jsonb,p_clips jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE j public.processing_jobs;
BEGIN
 SELECT * INTO j FROM public.processing_jobs WHERE id=p_job AND user_id=p_owner FOR UPDATE;
 IF NOT FOUND OR j.lease_token IS DISTINCT FROM p_lease OR j.revision <> p_revision OR j.lease_expires_at < now() OR j.pause_reason IS NOT NULL OR j.status IN ('completed','failed') THEN RETURN false; END IF;
 UPDATE public.clipadas_projects SET cues=p_cues,clips=CASE WHEN clips='[]'::jsonb THEN p_clips ELSE clips END WHERE id=j.project_id AND user_id=p_owner AND original_deleted_at IS NULL;
 UPDATE public.processing_jobs SET status='rendering',current_step_label='Renderizando cortes',revision=revision+1,updated_at=now(),lease_expires_at=now()+interval '20 minutes' WHERE id=j.id;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.save_processing_analysis(uuid,uuid,uuid,integer,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_processing_analysis(uuid,uuid,uuid,integer,jsonb,jsonb) TO service_role;
CREATE FUNCTION public.advance_processing_job(p_job uuid,p_owner uuid,p_lease uuid,p_revision integer,p_status text,p_progress integer,p_total integer,p_completed integer,p_label text,p_error text DEFAULT NULL,p_pause text DEFAULT NULL) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE j public.processing_jobs;
BEGIN
 SELECT * INTO j FROM public.processing_jobs WHERE id=p_job AND user_id=p_owner FOR UPDATE;
 IF NOT FOUND OR j.lease_token IS DISTINCT FROM p_lease OR j.revision <> p_revision OR j.lease_expires_at < now() OR j.pause_reason IS NOT NULL OR j.status IN ('completed','failed') THEN RETURN false; END IF;
 IF p_progress < j.progress_percent OR p_completed < j.completed_chunks OR p_total < j.total_chunks THEN RETURN false; END IF;
 IF p_status='completed' AND (p_progress <> 100 OR p_total <> p_completed) THEN RETURN false; END IF;
 UPDATE public.processing_jobs SET status=p_status,progress_percent=p_progress,total_chunks=p_total,completed_chunks=p_completed,current_step_label=p_label,error_message=p_error,pause_reason=p_pause,revision=revision+1,updated_at=now(),lease_expires_at=CASE WHEN p_status IN ('completed','failed') THEN NULL ELSE now()+interval '20 minutes' END WHERE id=j.id;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.advance_processing_job(uuid,uuid,uuid,integer,text,integer,integer,integer,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.advance_processing_job(uuid,uuid,uuid,integer,text,integer,integer,integer,text,text,text) TO service_role;