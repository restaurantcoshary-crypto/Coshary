// Serverless (Vercel) — sirve la carta de Coshary leída desde Airtable.
// Así el restaurante edita platos y precios desde Airtable, sin tocar código.
// El token de Airtable vive SOLO aquí (variable de entorno), nunca en el navegador.
// Si falta configuración, responde vacío y carta.html usa su carta de respaldo.

// Nombres de columna en la tabla de Airtable (cámbialos aquí si los pones distinto).
var COL = {
  // La tabla "Carta" de Menu Coshary tiene un solo campo de nombre (Plato),
  // y descripciones por idioma. Mismo nombre en los 3 idiomas (platos árabes).
  nombre: { es: 'Plato', en: 'Plato', ca: 'Plato' },
  desc:   { es: 'Descripcion_ES', en: 'Descripcion_EN', ca: 'Descripcion_CA' },
  precio: 'Precio',
  precioAlt: null,
  categoria: 'Categoria',
  orden: 'Orden',
  activo: 'Activo'
};

// Orden y traducción de las categorías (la columna Categoria en Airtable usa el nombre ES).
var CATS = [
  { es: 'Cremas y mezze', en: 'Dips & mezze',   ca: 'Cremes i mezze' },
  { es: 'Ensaladas',      en: 'Salads',         ca: 'Amanides' },
  { es: 'Platos',         en: 'Mains',          ca: 'Plats' },
  { es: 'Combinados',     en: 'Sharing plates', ca: 'Combinats' },
  { es: 'Bebidas',        en: 'Drinks',         ca: 'Begudes' }
];

function slug(s){ return String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''); }

function fmtPrice(v){
  if (v === undefined || v === null || v === '') return '';
  if (typeof v === 'number') return v.toFixed(2).replace('.', ',') + ' €';
  return String(v); // ya viene con formato
}

module.exports = async function handler(req, res) {
  var token = process.env.AIRTABLE_TOKEN;
  var baseId = process.env.AIRTABLE_BASE_ID;
  var table = process.env.AIRTABLE_TABLE || 'Carta';
  // Diagnóstico seguro (?debug=1): nunca revela el token, solo si existe.
  var isDebug = /[?&]debug=1(&|$)/.test(req.url || '');
  // Sin configurar → vacío: la web usa su carta de respaldo.
  if (!token || !baseId) {
    if (isDebug) { res.status(200).json({ debug: true, hasToken: !!token, hasBaseId: !!baseId, table: table }); return; }
    res.status(200).json([]); return;
  }

  try {
    var url = 'https://api.airtable.com/v0/' + baseId + '/' + encodeURIComponent(table) + '?pageSize=100';
    var records = [];
    var offset = null;
    do {
      var u = url + (offset ? '&offset=' + encodeURIComponent(offset) : '');
      var r = await fetch(u, { headers: { Authorization: 'Bearer ' + token } });
      if (!r.ok) {
        var errBody = '';
        try { errBody = await r.text(); } catch (e2) {}
        console.error('[carta] Airtable ' + r.status + ' tabla="' + table + '": ' + errBody);
        if (isDebug) { res.status(200).json({ debug: true, hasToken: true, hasBaseId: true, baseId: baseId, tokenPrefix: String(token).slice(0, 4), tokenLen: String(token).length, table: table, status: r.status, airtable: errBody.slice(0, 300) }); return; }
        res.status(200).json([]); return; // ante cualquier fallo, respaldo
      }
      var data = await r.json();
      records = records.concat(data.records || []);
      offset = data.offset || null;
    } while (offset);

    // catálogo de categorías (ES -> {es,en,ca})
    var catMap = {};
    CATS.forEach(function(c){ catMap[c.es.toLowerCase()] = c; });

    var byCat = {};   // catES -> { meta, items:[] }
    var order = [];   // orden de aparición de categorías

    records.forEach(function(rec){
      var f = rec.fields || {};
      if (f[COL.activo] === false) return; // ocultar si Activo está desmarcado
      var catName = f[COL.categoria] || 'Otros';
      var key = String(catName).toLowerCase();
      if (!byCat[key]) {
        var meta = catMap[key] || { es: catName, en: catName, ca: catName };
        byCat[key] = { meta: meta, items: [] };
        order.push(key);
      }
      byCat[key].items.push({
        _ord: Number(f[COL.orden]) || 0,
        p: fmtPrice(f[COL.precio]),
        pAlt: f[COL.precioAlt] || undefined,
        es: [ f[COL.nombre.es] || '', f[COL.desc.es] || '' ],
        en: [ f[COL.nombre.en] || f[COL.nombre.es] || '', f[COL.desc.en] || f[COL.desc.es] || '' ],
        ca: [ f[COL.nombre.ca] || f[COL.nombre.es] || '', f[COL.desc.ca] || f[COL.desc.es] || '' ]
      });
    });

    // ordenar categorías según CATS, las no listadas van al final por orden de aparición
    order.sort(function(a,b){
      var ia = CATS.findIndex(function(c){ return c.es.toLowerCase() === a; });
      var ib = CATS.findIndex(function(c){ return c.es.toLowerCase() === b; });
      if (ia === -1) ia = 999; if (ib === -1) ib = 999;
      return ia - ib;
    });

    var out = order.map(function(key){
      var g = byCat[key];
      g.items.sort(function(x,y){ return x._ord - y._ord; });
      g.items.forEach(function(it){ delete it._ord; });
      return {
        id: slug(g.meta.es),
        title: { es: g.meta.es, en: g.meta.en, ca: g.meta.ca },
        items: g.items
      };
    });

    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
    res.status(200).json(out);
  } catch (e) {
    res.status(200).json([]); // ante error, respaldo
  }
};
