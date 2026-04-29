REVOKE ALL ON FUNCTION public.get_conversation_summaries() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_chat_bootstrap(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_conversation_summaries() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_chat_bootstrap(uuid) TO authenticated;