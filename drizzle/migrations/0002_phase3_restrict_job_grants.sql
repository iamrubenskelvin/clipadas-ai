REVOKE ALL ON TABLE public.processing_jobs FROM anon, authenticated;
GRANT SELECT ON TABLE public.processing_jobs TO authenticated;
GRANT ALL ON TABLE public.processing_jobs TO service_role;