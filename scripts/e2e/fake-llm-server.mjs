// Faux fournisseur LLM pour les tests E2E (aucun téléchargement de modèle nécessaire).
//   Ollama natif : /api/tags, /api/chat, /api/embed  (comme le service « ollama » du docker-compose)
//   OpenAI       : /v1/models, /v1/chat/completions   (comme Groq / OpenRouter)
//   /quota/v1/*  : répond toujours 429 (test de bascule)
// Les embeddings imitent bge-m3 (1024 dimensions, normalisés) avec un petit vocabulaire de concepts :
// « chiffre d'affaires », « revenu », « montant »… tombent sur le même axe, ce qu'un hachage lexical ne voit pas.
import http from 'node:http';

const PORT = Number(process.env.FAKE_LLM_PORT || 11999);
const DIMENSIONS = 1024;
const CONCEPTS = [
  ['chiffre', 'affaires', 'revenu', 'revenue', 'recette', 'montant', 'amount', 'ca', 'turnover'],
  ['pays', 'country', 'nation', 'territoire', 'region'],
  ['produit', 'product', 'article', 'item', 'reference'],
  ['date', 'jour', 'mois', 'annee', 'created', 'periode', 'year', 'month'],
  ['client', 'customer', 'email', 'acheteur']
];
const stats = { embedCalls: 0, embeddedTexts: 0, chatCalls: {}, quotaCalls: 0 };

const normalize = (text) => String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
function embed(text) {
  const vector = new Array(DIMENSIONS).fill(0);
  for (const raw of normalize(text)) {
    const word = raw.length > 3 ? raw.replace(/s$/, '') : raw; // pluriels : « recettes » ≈ « recette »
    const concept = CONCEPTS.findIndex((words) => words.includes(word));
    if (concept >= 0) vector[concept] += 1;
    else vector[100 + ([...word].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 900)] += 0.15;
  }
  const norm = Math.hypot(...vector) || 1;
  return vector.map((value) => value / norm);
}

const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    const body = raw ? JSON.parse(raw) : {};
    const send = (status, payload, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(payload));
    };
    const sql = 'SELECT country AS pays, SUM(amount) AS chiffre_affaires FROM public.orders GROUP BY country ORDER BY chiffre_affaires DESC LIMIT 20';
    const answer = JSON.stringify({ sql, confidence: 0.9, reasoning: 'Somme des montants par pays.', intent: 'breakdown' });

    if (req.url === '/__stats') return send(200, stats);
    if (req.url === '/api/tags') return send(200, { models: [{ name: 'bge-m3:latest' }, { name: 'sqlcoder:7b' }] });
    if (req.url === '/api/embed') {
      const inputs = Array.isArray(body.input) ? body.input : [body.input];
      stats.embedCalls += 1;
      stats.embeddedTexts += inputs.length;
      return send(200, { model: body.model, embeddings: inputs.map(embed) });
    }
    if (req.url === '/api/chat') {
      stats.chatCalls[`ollama:${body.model}`] = (stats.chatCalls[`ollama:${body.model}`] || 0) + 1;
      return send(200, { model: body.model, message: { role: 'assistant', content: answer }, prompt_eval_count: 900, eval_count: 60, done: true });
    }
    if (req.url === '/v1/models') return send(200, { data: [{ id: 'fake-sql-pro' }, { id: 'fake-narrator' }] });
    if (req.url === '/v1/chat/completions') {
      stats.chatCalls[`openai:${body.model}`] = (stats.chatCalls[`openai:${body.model}`] || 0) + 1;
      return send(200, {
        model: body.model,
        choices: [{ message: { content: answer } }],
        usage: { prompt_tokens: 800, completion_tokens: 50, total_tokens: 850 }
      });
    }
    if (req.url?.startsWith('/quota/')) {
      stats.quotaCalls += 1;
      return send(429, { error: 'rate limit' }, { 'retry-after': '60' });
    }
    send(404, { error: `route inconnue ${req.url}` });
  });
});

server.listen(PORT, '127.0.0.1', () => console.log(`fake LLM server on http://127.0.0.1:${PORT}`));
