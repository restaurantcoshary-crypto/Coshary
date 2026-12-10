// Serverless function (Vercel) — proxy mínimo a la API de Anthropic.
// La clave API vive SOLO aquí (variable de entorno ANTHROPIC_API_KEY en Vercel),
// nunca en el navegador. El bucle de herramientas lo lleva el cliente.

// Modelo: para cambiar a uno más barato (~40x menos), usa 'claude-haiku-5-5'.
var MODEL = 'claude-opus-5-5';
var MAX_TOKENS = 600;
var MAX_MESSAGES = 40;

// Solo estos orígenes pueden usar el endpoint (evita que gasten tu saldo desde fuera).
var ALLOWED = [
  'https://coshary777382.vercel.app',
  'https://coshary.com',
  'https://www.coshary.com'
];

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method_not_allowed' });
    return;
  }

  var origin = req.headers.origin || '';
  var isLocal = origin.indexOf('http://localhost') === 0 || origin.indexOf('http://127.0.0.1') === 0;
  if (origin && ALLOWED.indexOf(origin) === -1 && !isLocal) {
    res.status(403).json({ error: 'forbidden_origin' });
    return;
  }

  var key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    res.status(500).json({ error: 'missing_api_key' });
    return;
  }

  try {
    var body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body || '{}'); } catch (e) { body = {}; } }
    body = body || {};
    var messages = Array.isArray(body.messages) ? body.messages : [];
    var tools = Array.isArray(body.tools) ? body.tools : [];
    if (!messages.length) { res.status(400).json({ error: 'no_messages' }); return; }
    if (messages.length > MAX_MESSAGES) messages = messages.slice(-MAX_MESSAGES);

    var payload = {
      model: MODEL,
      max_tokens: MAX_TOKENS,
      output_config: { effort: 'low' },
      messages: messages
    };
    if (tools.length) payload.tools = tools;

    var r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(payload)
    });

    var data = await r.json();
    if (!r.ok) {
      res.status(r.status).json({ error: 'upstream_error', status: r.status });
      return;
    }
    res.status(200).json({ content: data.content, stop_reason: data.stop_reason });
  } catch (e) {
    res.status(500).json({ error: 'server_error' });
  }
};
