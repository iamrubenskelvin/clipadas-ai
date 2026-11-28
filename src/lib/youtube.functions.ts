import { createServerFn } from "@tanstack/react-start";
import { youtubeVideoId, YOUTUBE_ACCESS_MESSAGE } from "./clipadas";
export const inspectYouTube = createServerFn({ method: "POST" }).inputValidator((value: { url: string }) => {
  const id = youtubeVideoId(typeof value?.url === "string" ? value.url : "");
  if (!id) throw new Error("Informe um link válido de um vídeo gravado do YouTube.");
  return { id };
}).handler(async ({ data }) => {
  try {
    const response = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${data.id}`)}&format=json`);
    if (!response.ok) return { title: null, author: null, warning: `Não foi possível consultar as informações públicas (${response.status}).`, accessMessage: YOUTUBE_ACCESS_MESSAGE };
    const metadata = await response.json() as { title?: string; author_name?: string };
    return { title: metadata.title ?? null, author: metadata.author_name ?? null, warning: null, accessMessage: YOUTUBE_ACCESS_MESSAGE };
  } catch { return { title: null, author: null, warning: "As informações públicas do YouTube estão indisponíveis.", accessMessage: YOUTUBE_ACCESS_MESSAGE }; }
});