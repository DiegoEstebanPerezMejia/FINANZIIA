// Proveedores de IA. Se elige con AI_PROVIDER o, si no se define, por la primera clave encontrada:
//   gemini     → GEMINI_API_KEY   (Google AI Studio; tiene nivel gratuito con límites)
//   groq       → GROQ_API_KEY     (nivel gratuito con límites; API compatible con OpenAI)
//   openrouter → OPENROUTER_API_KEY (modelos con sufijo ":free")
//   openai     → AI_API_KEY + AI_BASE_URL (cualquier servicio compatible con OpenAI)
//   anthropic  → ANTHROPIC_API_KEY (de pago)
// AI_MODEL (o ANTHROPIC_MODEL para anthropic) cambia el modelo. Los límites y modelos gratuitos
// cambian con frecuencia: confírmalos en la documentación del proveedor.

const env = (k) => (process.env[k] || '').trim();

async function post(url, headers, body, signal) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
  if (!res.ok) {
    console.error('Error de la API de IA:', res.status, (await res.text()).slice(0, 300));
    return null;
  }
  return res.json();
}

const asBlocks = (c) => (typeof c === 'string' ? [{ type: 'text', text: c }] : c);

// ---------- Anthropic ----------
function anthropic() {
  const model = env('ANTHROPIC_MODEL') || env('AI_MODEL') || 'claude-sonnet-5-5';
  return {
    name: 'anthropic', model, vision: true,
    async call({ system, messages, maxTokens, signal }) {
      const msgs = messages.map((m) => ({
        role: m.role,
        content: typeof m.content === 'string' ? m.content : m.content.map((b) =>
          b.type === 'file'
            ? b.mime === 'application/pdf'
              ? { type: 'document', source: { type: 'base64', media_type: b.mime, data: b.data } }
              : { type: 'image', source: { type: 'base64', media_type: b.mime, data: b.data } }
            : b),
      }));
      const d = await post('https://api.anthropic.com/v1/messages',
        { 'x-api-key': env('ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01' },
        { model, max_tokens: maxTokens, system, messages: msgs }, signal);
      if (!d) return { error: true };
      return {
        text: (d.content || []).map((b) => b.text || '').join('\n').trim(),
        inputTokens: d.usage?.input_tokens, outputTokens: d.usage?.output_tokens,
      };
    },
  };
}

// ---------- Google Gemini (REST generateContent) ----------
function gemini() {
  const model = env('AI_MODEL') || 'gemini-2.5-flash';
  return {
    name: 'gemini', model, vision: true,
    async call({ system, messages, maxTokens, signal }) {
      const contents = messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: asBlocks(m.content).map((b) => (b.type === 'file' ? { inlineData: { mimeType: b.mime, data: b.data } } : { text: b.text })),
      }));
      const d = await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { 'x-goog-api-key': env('GEMINI_API_KEY') },
        {
          systemInstruction: { parts: [{ text: system }] }, contents,
          // los modelos con "razonamiento" gastan parte de este límite pensando: se deja margen
          generationConfig: { maxOutputTokens: maxTokens * 3 },
        }, signal);
      if (!d) return { error: true };
      const text = (d.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n').trim();
      return { text, inputTokens: d.usageMetadata?.promptTokenCount, outputTokens: d.usageMetadata?.candidatesTokenCount };
    },
  };
}

// ---------- Compatible con OpenAI (Groq, OpenRouter, otros) ----------
function openaiLike({ name, baseUrl, key, model, vision, extraHeaders = {} }) {
  return {
    name, model, vision,
    async call({ system, messages, maxTokens, signal }) {
      const msgs = [{ role: 'system', content: system }];
      for (const m of messages) {
        if (typeof m.content === 'string') { msgs.push({ role: m.role, content: m.content }); continue; }
        msgs.push({
          role: m.role,
          content: m.content.map((b) => (b.type === 'file'
            ? { type: 'image_url', image_url: { url: `data:${b.mime};base64,${b.data}` } }
            : { type: 'text', text: b.text })),
        });
      }
      const d = await post(`${baseUrl.replace(/\/+$/, '')}/chat/completions`,
        { authorization: `Bearer ${key}`, ...extraHeaders },
        { model, messages: msgs, max_tokens: maxTokens * 2 }, signal);
      if (!d) return { error: true };
      return {
        text: (d.choices?.[0]?.message?.content || '').trim(),
        inputTokens: d.usage?.prompt_tokens, outputTokens: d.usage?.completion_tokens,
      };
    },
  };
}

const visionFlag = (def) => (env('AI_VISION') ? env('AI_VISION') === 'true' : def);

function build(name) {
  switch (name) {
    case 'anthropic': return env('ANTHROPIC_API_KEY') ? anthropic() : null;
    case 'gemini': return env('GEMINI_API_KEY') ? gemini() : null;
    case 'groq':
      return env('GROQ_API_KEY')
        ? openaiLike({ name, baseUrl: 'https://api.groq.com/openai/v1', key: env('GROQ_API_KEY'),
            model: env('AI_MODEL') || 'openai/gpt-oss-20b', vision: visionFlag(false) })
        : null;
    case 'openrouter':
      return env('OPENROUTER_API_KEY')
        ? openaiLike({ name, baseUrl: 'https://openrouter.ai/api/v1', key: env('OPENROUTER_API_KEY'),
            model: env('AI_MODEL') || 'openrouter/free', vision: visionFlag(false),
            extraHeaders: { 'X-Title': 'Finanzia' } })
        : null;
    case 'openai':
      return env('AI_API_KEY') && env('AI_BASE_URL') && env('AI_MODEL')
        ? openaiLike({ name, baseUrl: env('AI_BASE_URL'), key: env('AI_API_KEY'), model: env('AI_MODEL'), vision: visionFlag(false) })
        : null;
    default: return null;
  }
}

const ORDER = ['gemini', 'groq', 'openrouter', 'openai', 'anthropic'];

// Se evalúa en cada llamada para que los cambios de entorno surtan efecto sin tocar el código.
function current() {
  const forced = env('AI_PROVIDER').toLowerCase();
  if (forced) return build(forced);
  for (const n of ORDER) { const p = build(n); if (p) return p; }
  return null;
}

module.exports = { current };
