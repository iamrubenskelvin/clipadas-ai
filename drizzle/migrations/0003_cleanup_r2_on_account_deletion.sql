CREATE FUNCTION public.cleanup_deleted_user_r2_config() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 DELETE FROM public.user_r2_configs WHERE user_id = OLD.id;
 RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.cleanup_deleted_user_r2_config() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER cleanup_deleted_user_r2_config AFTER DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION public.cleanup_deleted_user_r2_config();