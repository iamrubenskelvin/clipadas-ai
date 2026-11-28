ALTER TABLE public.clipadas_projects ADD COLUMN original_deleted_at timestamptz, ADD COLUMN original_delete_pending boolean NOT NULL DEFAULT false;
CREATE TABLE public.processing_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
 project_id uuid NOT NULL REFERENCES public.clipadas_projects(id) ON DELETE CASCADE,
 source_type text NOT NULL CHECK(source_type IN ('r2_upload','youtube_url')), source_ref text NOT NULL,
 duration_seconds integer NOT NULL CHECK(duration_seconds BETWEEN 5 AND 54000),
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','downloading','chunking','transcribing','analyzing_ai','rendering','completed','failed')),
 progress_percent integer NOT NULL DEFAULT 0 CHECK(progress_percent BETWEEN 0 AND 100), current_step_label text NOT NULL DEFAULT 'Aguardando processador',
 total_chunks integer NOT NULL DEFAULT 0 CHECK(total_chunks >= 0), completed_chunks integer NOT NULL DEFAULT 0 CHECK(completed_chunks >= 0 AND completed_chunks <= total_chunks),
 error_message text, retry_count integer NOT NULL DEFAULT 0, pause_reason text,
 lease_token uuid, lease_expires_at timestamptz, dispatched_at timestamptz, revision integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,project_id)
);
GRANT SELECT ON public.processing_jobs TO authenticated;
GRANT ALL ON public.processing_jobs TO service_role;
ALTER TABLE public.processing_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner reads processing jobs" ON public.processing_jobs FOR SELECT TO authenticated USING(user_id = (SELECT auth.uid()));
CREATE INDEX processing_jobs_owner_created ON public.processing_jobs(user_id, created_at DESC);
CREATE FUNCTION public.enqueue_processing_job(p_owner uuid,p_project uuid,p_type text,p_ref text,p_duration integer) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p public.clipadas_projects; j uuid;
BEGIN
 SELECT * INTO p FROM public.clipadas_projects WHERE id=p_project AND user_id=p_owner FOR UPDATE;
 IF NOT FOUND OR p.original_deleted_at IS NOT NULL OR p.original_delete_pending THEN RAISE EXCEPTION 'Original indisponível'; END IF;
 IF (p_type='r2_upload' AND (p.video_storage <> 'r2' OR p.video_path <> p_ref)) OR (p_type='youtube_url' AND (p.video_storage <> 'youtube' OR p.video_path <> p_ref)) THEN RAISE EXCEPTION 'Fonte inválida'; END IF;
 INSERT INTO public.processing_jobs(user_id,project_id,source_type,source_ref,duration_seconds) VALUES(p_owner,p_project,p_type,p_ref,p_duration) ON CONFLICT(user_id,project_id) DO NOTHING;
 SELECT id INTO j FROM public.processing_jobs WHERE user_id=p_owner AND project_id=p_project; RETURN j;
END $$;
REVOKE ALL ON FUNCTION public.enqueue_processing_job(uuid,uuid,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_processing_job(uuid,uuid,text,text,integer) TO service_role;
CREATE FUNCTION public.claim_original_deletion(p_owner uuid,p_project uuid,p_key text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p public.clipadas_projects;
BEGIN
 SELECT * INTO p FROM public.clipadas_projects WHERE id=p_project AND user_id=p_owner FOR UPDATE;
 IF NOT FOUND OR p.video_storage <> 'r2' OR p.video_path <> p_key THEN RAISE EXCEPTION 'Original não pertence ao projeto'; END IF;
 IF EXISTS(SELECT 1 FROM public.processing_jobs WHERE project_id=p_project AND user_id=p_owner AND status NOT IN ('completed','failed')) THEN RAISE EXCEPTION 'Aguarde o processamento antes de excluir o original'; END IF;
 UPDATE public.clipadas_projects SET original_delete_pending=true WHERE id=p_project AND user_id=p_owner;
END $$;
REVOKE ALL ON FUNCTION public.claim_original_deletion(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_original_deletion(uuid,uuid,text) TO service_role;
CREATE FUNCTION public.claim_processing_job(p_job uuid,p_owner uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t uuid;
BEGIN
 UPDATE public.processing_jobs SET lease_token=gen_random_uuid(), lease_expires_at=now()+interval '20 minutes',updated_at=now(),status=CASE WHEN source_type='youtube_url' THEN 'downloading' ELSE 'chunking' END,current_step_label='Preparando a live',revision=revision+1
 WHERE id=p_job AND user_id=p_owner AND pause_reason IS NULL AND status NOT IN ('completed','failed') AND (lease_expires_at IS NULL OR lease_expires_at < now()) RETURNING lease_token INTO t;
 RETURN t;
END $$;
REVOKE ALL ON FUNCTION public.claim_processing_job(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_processing_job(uuid,uuid) TO service_role;
CREATE FUNCTION public.processing_jobs_ring() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE owner uuid;
BEGIN
 FOR owner IN SELECT DISTINCT user_id FROM changed_rows LOOP
 PERFORM realtime.send('{}'::jsonb,'changed','processing:'||owner::text,true);
 END LOOP; RETURN NULL;
END $$;
CREATE TRIGGER processing_jobs_insert_ring AFTER INSERT ON public.processing_jobs REFERENCING NEW TABLE AS changed_rows FOR EACH STATEMENT EXECUTE FUNCTION public.processing_jobs_ring();
CREATE TRIGGER processing_jobs_update_ring AFTER UPDATE ON public.processing_jobs REFERENCING NEW TABLE AS changed_rows FOR EACH STATEMENT EXECUTE FUNCTION public.processing_jobs_ring();
CREATE TRIGGER processing_jobs_delete_ring AFTER DELETE ON public.processing_jobs REFERENCING OLD TABLE AS changed_rows FOR EACH STATEMENT EXECUTE FUNCTION public.processing_jobs_ring();
CREATE POLICY "Owner receives private processing signals" ON realtime.messages FOR SELECT TO authenticated USING(realtime.topic() = 'processing:'||(SELECT auth.uid())::text);
ALTER PUBLICATION supabase_realtime ADD TABLE public.processing_jobs;
COMMENT ON COLUMN public.processing_jobs.user_id IS 'Owner UUID; lifecycle follows the owned project, without a foreign key to managed auth schema.';