// Counts events per day. Stores a date, one of these words and a number; nothing about who it was or what was pasted.
const WORDS = ["open", "check", "error", "error-search", "error-copy", "order"];
export async function onRequestPost({request, env}) {
  const word = (await request.text()).slice(0, 20), here = new URL(request.url).origin;
  if (env.DB && WORDS.includes(word) && request.headers.get("origin") === here)
    await env.DB.prepare("INSERT INTO c (day, word, n) VALUES (date('now'), ?, 1) ON CONFLICT (day, word) DO UPDATE SET n = n + 1").bind(word).run();
  return new Response(null, {status: 204});
}
