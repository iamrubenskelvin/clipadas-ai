CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text,
  avatar_url text,
  caption_style jsonb,
  watermark_style jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Dono le o proprio perfil" ON public.profiles FOR SELECT TO authenticated USING ((select auth.uid()) = id);
CREATE POLICY "Dono cria o proprio perfil" ON public.profiles FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = id);
CREATE POLICY "Dono atualiza o proprio perfil" ON public.profiles FOR UPDATE TO authenticated USING ((select auth.uid()) = id) WITH CHECK ((select auth.uid()) = id);
CREATE TABLE public.clipadas_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  channel text NOT NULL,
  video_path text NOT NULL,
  video_name text NOT NULL,
  duration double precision NOT NULL,
  cues jsonb NOT NULL DEFAULT '[]'::jsonb,
  clips jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.clipadas_projects TO authenticated;
GRANT ALL ON public.clipadas_projects TO service_role;
ALTER TABLE public.clipadas_projects ENABLE ROW LEVEL SECURITY;
CREATE INDEX clipadas_projects_user_created_idx ON public.clipadas_projects (user_id, created_at DESC);
CREATE POLICY "Dono le seus projetos" ON public.clipadas_projects FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "Dono cria seus projetos" ON public.clipadas_projects FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Dono atualiza seus projetos" ON public.clipadas_projects FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Dono exclui seus projetos" ON public.clipadas_projects FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
CREATE TABLE public.clipadas_ai_blocks (
 model text PRIMARY KEY, status integer NOT NULL, message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.clipadas_ai_blocks TO service_role;
REVOKE ALL ON public.clipadas_ai_blocks FROM anon, authenticated;
ALTER TABLE public.clipadas_ai_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profiles, public.clipadas_projects FROM anon;
CREATE POLICY "clipadas-videos dono le" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'clipadas-videos' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "clipadas-videos dono envia" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'clipadas-videos' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "clipadas-videos dono atualiza" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'clipadas-videos' AND (storage.foldername(name))[1] = (select auth.uid())::text) WITH CHECK (bucket_id = 'clipadas-videos' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "clipadas-videos dono exclui" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'clipadas-videos' AND (storage.foldername(name))[1] = (select auth.uid())::text);