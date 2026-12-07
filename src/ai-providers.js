// Proveedor de IA: Google Gemini (REST generateContent). Se activa con GEMINI_API_KEY.
// AI_MODEL cambia el modelo. Los modelos disponibles cambian con el tiempo (Google retira modelos):
// si ves errores 404 en los logs, revisa https://ai.google.dev/gemini-api/docs/deprecations

const env = (k) => (process.env[k] || '').trim();
const asBlocks = (c) => (typeof c === 'string' ? [{ type: 'text', text: c }] : c);

function gemini() {
  const model = env('AI_MODEL') || 'gemini-3.5-flash-lite';
  return {
    name: 'gemini', model, vision: true,
    async call({ system, messages, maxTokens, signal }) {
      const contents = messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: asBlocks(m.content).map((b) => (b.type === 'file' ? { inlineData: { mimeType: b.mime, data: b.data } } : { text: b.text })),
      }));
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': env('GEMINI_API_KEY') },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents,
            // los modelos con "razonamiento" gastan parte de este límite pensando: se deja margen
            generationConfig: { maxOutputTokens: maxTokens * 3 },
          }),
          signal,
        }
      );
      if (!res.ok) {
        console.error(`Error de la API de IA (modelo ${model}):`, res.status, (await res.text()).slice(0, 300));
        return { error: true };
      }
      const d = await res.json();
      const text = (d.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n').trim();
      return { text, inputTokens: d.usageMetadata?.promptTokenCount, outputTokens: d.usageMetadata?.candidatesTokenCount };
    },
  };
}

const current = () => (env('GEMINI_API_KEY') ? gemini() : null);

module.exports = { current };
