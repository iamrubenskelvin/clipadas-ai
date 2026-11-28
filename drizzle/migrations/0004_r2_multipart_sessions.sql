ALTER TABLE public.clipadas_projects ADD COLUMN IF NOT EXISTS video_storage text NOT NULL DEFAULT 'cloud' CHECK (video_storage IN ('cloud','r2'));
ALTER TABLE public.clipadas_projects ADD COLUMN IF NOT EXISTS r2_exports jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE TABLE public.r2_uploads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
 config_id uuid NOT NULL REFERENCES public.user_r2_configs(id) ON DELETE CASCADE,
 object_key text NOT NULL UNIQUE, upload_id text,
 file_name text NOT NULL, file_size bigint NOT NULL CHECK (file_size > 0 AND file_size <= 9126805504), content_type text NOT NULL,
 purpose text NOT NULL CHECK (purpose IN ('source','clip')),
 project_id uuid REFERENCES public.clipadas_projects(id) ON DELETE CASCADE, clip_id text,
 status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','uploading','complete','aborted','deleted')),
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.r2_uploads TO authenticated;
GRANT ALL ON public.r2_uploads TO service_role;
ALTER TABLE public.r2_uploads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner reads own uploads" ON public.r2_uploads FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE INDEX r2_uploads_owner_status ON public.r2_uploads(user_id,status);
CREATE FUNCTION public.reserve_r2_upload(p_owner uuid, p_key text, p_name text, p_size bigint, p_type text, p_purpose text, p_project uuid DEFAULT NULL, p_clip text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cfg public.user_r2_configs; reserved bigint; result uuid;
BEGIN
 SELECT * INTO cfg FROM public.user_r2_configs WHERE user_id = p_owner AND is_connected FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Conecte seu Cloudflare R2 antes de enviar novos vídeos.'; END IF;
 SELECT coalesce(sum(file_size),0) INTO reserved FROM public.r2_uploads WHERE user_id = p_owner AND config_id = cfg.id AND status IN ('reserved','uploading');
 IF p_size <= 0 OR cfg.used_bytes + reserved + p_size > 9126805504 THEN RAISE EXCEPTION 'Espaço insuficiente no R2: este envio ultrapassa o limite seguro de 8,5 GB.'; END IF;
 INSERT INTO public.r2_uploads(user_id,config_id,object_key,file_name,file_size,content_type,purpose,project_id,clip_id) VALUES(p_owner,cfg.id,p_key,p_name,p_size,p_type,p_purpose,p_project,p_clip) RETURNING id INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.reserve_r2_upload(uuid,text,text,bigint,text,text,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_r2_upload(uuid,text,text,bigint,text,text,uuid,text) TO service_role;