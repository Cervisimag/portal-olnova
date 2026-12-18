/* Sección "Análisis económico y rentabilidad". Usa window.Motor (js/motor.js) y los datos de data/data.js (OL) y data/tech*. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (v, d = 0) => (v == null || !isFinite(v) ? '—' : v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const eur = v => (v == null || !isFinite(v) ? '—' : nf(Math.round(v)) + ' €');
  const eur2 = v => (v == null || !isFinite(v) ? '—' : nf(v, 2) + ' €');
  const porc = v => (v == null || !isFinite(v) ? '—' : nf(v * 100, 1) + ' %');
  const anios = v => (v == null || !isFinite(v) ? 'No se recupera' : nf(v, 1) + ' años');
  const getJ = u => fetch(u, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : [])).catch(() => []);
  const leer = el => { const v = parseFloat(String(el.value).replace(',', '.')); return isFinite(v) ? v : null; };

  /* ---------- Datos de referencia Olnova (valores iniciales editables; no son especificaciones garantizadas) ---------- */
  const REF = {
    'OLNOVA Model 5': { precio: 245000, consumoLh: 20, tph: { RCD: 80 }, nota: 'RCD 80–100 t/h (se usa 80 t/h, extremo inferior)' },
    'OLNOVA 65 DK': { precio: 390000, consumoLh: 30, tph: { RSU: 20, Madera: 30 } },
    'OLNOVA 75 DK': { precio: 480000, consumoLh: 40, tph: { RSU: 50, Madera: 60 } },
    'OLNOVA 85 DK': { precio: 620000, consumoLh: 60, tph: { RSU: 100 } },
    'OLNOVA 95 DK': { precio: 710000, consumoLh: 85, tph: { RSU: 200 } }
  };
  const MATERIALES = ['RSU', 'RCD', 'Madera', 'Voluminosos', 'Residuos industriales', 'Compost', 'Biomasa', 'Otros'];
  const BRB = ['Arjes', 'Doppstadt', 'Edge', 'Eggersmann', 'Hammel', 'Haas', 'Komptech', 'Pronar', 'Tana', 'Terex Ecotec', 'Untha', 'Weima'];
  const MAX_M = 5;

  /* ---------- Parámetros compartidos (trabajo, costes, financiación, horizonte) ---------- */
  const SECCIONES = [
    { titulo: 'Trabajo', campos: [
      { k: 'material', label: 'Material', tipo: 'sel', opts: MATERIALES, def: 'RSU', src: 'hipótesis' },
      { k: 'tonAnuales', label: 'Toneladas anuales disponibles (demanda base)', unit: 't/año', def: 30000, src: 'hipótesis' },
      { k: 'enfoque', label: 'Enfoque de demanda', tipo: 'sel', opts: [['A', 'A · Demanda fija (todas procesan lo mismo)'], ['B', 'B · Potencial productivo (suma la demanda adicional justificada)']], def: 'A', src: 'hipótesis' },
      { k: 'demandaAdicional', label: 'Demanda comercial adicional justificada (solo enfoque B)', unit: 't/año', def: 0, src: 'sin dato' },
      { k: 'justificacionDemanda', label: 'Justificación de esa demanda (cliente, contrato, oferta…)', tipo: 'txt', def: '', src: 'sin dato' },
      { k: 'horasDia', label: 'Horas de trabajo al día', unit: 'h', def: 10, src: 'hipótesis' },
      { k: 'diasAnio', label: 'Días de trabajo al año', unit: 'días', def: 220, src: 'hipótesis' },
      { k: 'disponibilidad', label: 'Disponibilidad mecánica', unit: '%', def: 85, src: 'hipótesis' },
      { k: 'utilizacion', label: 'Utilización efectiva', unit: '%', def: 80, src: 'hipótesis' },
      { k: 'operarios', label: 'Número de operarios', unit: 'personas', def: 1, src: 'hipótesis' },
      { k: 'costeHoraPersonal', label: 'Coste horario de personal', unit: '€/h', def: 30, src: 'referencia comercial' },
      { k: 'precioCombustible', label: 'Precio del combustible', unit: '€/l', def: 1.35, src: 'referencia comercial' },
      { k: 'precioKwh', label: 'Precio de la electricidad (máquinas eléctricas)', unit: '€/kWh', def: null, src: 'sin dato' },
      { k: 'precioServicio', label: 'Precio de venta del servicio de trituración', unit: '€/t', def: null, src: 'sin dato' },
      { k: 'ingresoMaterial', label: 'Ingresos por valorización del material', unit: '€/t', def: 0, src: 'hipótesis' }
    ] },
    { titulo: 'Costes de operación', campos: [
      { k: 'mantModo', label: 'Mantenimiento: modo de cálculo', tipo: 'sel', opts: [['pct', '% anual del precio (provisional)'], ['horas', '€ por hora (real)'], ['contrato', 'Contrato anual']], def: 'pct', src: 'hipótesis' },
      { k: 'mantPct', label: 'Mantenimiento provisional', unit: '% anual', def: 6, src: 'hipótesis' },
      { k: 'mantEurH', label: 'Mantenimiento y reparaciones (por hora)', unit: '€/h', def: 0, src: 'sin dato' },
      { k: 'mantContratoAnual', label: 'Contrato de mantenimiento', unit: '€/año', def: 0, src: 'sin dato' },
      { k: 'desgasteEurH', label: 'Cuchillas y elementos de desgaste', unit: '€/h', def: 0, src: 'sin dato' },
      { k: 'lubFiltrosEurH', label: 'Lubricantes y filtros', unit: '€/h', def: 0, src: 'sin dato' },
      { k: 'adblueEurH', label: 'AdBlue (si corresponde)', unit: '€/h', def: 0, src: 'sin dato' },
      { k: 'manipulacionEurH', label: 'Manipulación y alimentación', unit: '€/h', def: 0, src: 'sin dato' },
      { k: 'otrosConsumiblesEurH', label: 'Otros consumibles', unit: '€/h', def: 0, src: 'sin dato' },
      { k: 'seguroActivo', label: 'Incluir seguro', tipo: 'bool', def: false, src: 'sin dato' },
      { k: 'seguroPct', label: 'Seguro', unit: '% anual s/ inversión', def: 0, src: 'sin dato' },
      { k: 'administracionAnual', label: 'Costes administrativos atribuibles', unit: '€/año', def: 0, src: 'sin dato' },
      { k: 'alquilerAnual', label: 'Alquiler de instalaciones imputable', unit: '€/año', def: 0, src: 'sin dato' },
      { k: 'personalFijoAnual', label: 'Personal fijo', unit: '€/año', def: 0, src: 'sin dato' },
      { k: 'disponibilidadAnual', label: 'Costes de disponibilidad', unit: '€/año', def: 0, src: 'sin dato' },
      { k: 'otrosFijosAnual', label: 'Otros gastos generales asignados', unit: '€/año', def: 0, src: 'sin dato' }
    ] },
    { titulo: 'IVA', campos: [
      { k: 'ivaPct', label: 'Tipo de IVA aplicable (los importes de entrada son sin IVA; 0 = no modelar)', unit: '%', def: 21, src: 'hipótesis' },
      { k: 'ivaRecuperablePct', label: 'Parte del IVA que se recupera (100 = IVA deducible; 0 = no recuperable)', unit: '%', def: 100, src: 'hipótesis' },
      { k: 'ivaDesfaseMeses', label: 'Meses hasta recuperar el IVA (solo para la caja a adelantar)', unit: 'meses', def: 3, src: 'hipótesis' }
    ] },
    { titulo: 'Inversión y financiación', campos: [
      { k: 'financiacion', label: 'Forma de adquisición', tipo: 'sel', opts: [['contado', 'Compra al contado'], ['prestamo', 'Préstamo bancario'], ['leasing', 'Leasing financiero'], ['renting', 'Renting'], ['operativo', 'Alquiler operativo'], ['personalizada', 'Financiación personalizada']], def: 'contado', src: 'hipótesis' },
      { k: 'descuentoPct', label: 'Descuento sobre precio de lista', unit: '%', def: 0, src: 'sin dato' },
      { k: 'transporte', label: 'Transporte', unit: '€', def: 0, src: 'sin dato' },
      { k: 'puestaEnMarcha', label: 'Puesta en marcha', unit: '€', def: 0, src: 'sin dato' },
      { k: 'formacion', label: 'Formación', unit: '€', def: 0, src: 'sin dato' },
      { k: 'opcionales', label: 'Equipamientos opcionales', unit: '€', def: 0, src: 'sin dato' },
      { k: 'entradaPct', label: 'Entrada inicial', unit: '% de la inversión', def: 20, src: 'hipótesis' },
      { k: 'tin', label: 'Tipo de interés (TIN)', unit: '%', def: 6, src: 'hipótesis' },
      { k: 'plazo', label: 'Plazo', unit: 'años', def: 5, src: 'hipótesis' },
      { k: 'carencia', label: 'Periodo de carencia (solo intereses)', unit: 'años', def: 0, src: 'hipótesis' },
      { k: 'comisionPct', label: 'Comisión de apertura', unit: '% s/ capital', def: 0, src: 'sin dato' },
      { k: 'opcionCompraPct', label: 'Opción de compra (leasing)', unit: '% inversión', def: 10, src: 'hipótesis' },
      { k: 'rentaAnual', label: 'Cuota anual de renting o alquiler operativo', unit: '€/año', def: 0, src: 'sin dato' },
      { k: 'residualPct', label: 'Valor residual al final del horizonte', unit: '% inversión', def: 0, src: 'hipótesis' },
      { k: 'vidaUtil', label: 'Vida útil contable', unit: 'años', def: 10, src: 'hipótesis' },
      { k: 'capitalCirculante', label: 'Capital circulante', unit: '€', def: 0, src: 'hipótesis' }
    ] },
    { titulo: 'Horizonte y supuestos', campos: [
      { k: 'horizonte', label: 'Horizonte de análisis', unit: 'años (1–15)', def: 5, src: 'hipótesis' },
      { k: 'inflacion', label: 'Inflación de costes e ingresos', unit: '% anual', def: 0, src: 'hipótesis' },
      { k: 'envejecimientoMant', label: 'Aumento del mantenimiento por envejecimiento', unit: '% anual', def: 0, src: 'hipótesis' },
      { k: 'tasaDescuento', label: 'Tasa de descuento (VAN)', unit: '%', def: 8, src: 'hipótesis' },
      { k: 'impuesto', label: 'Tipo de impuesto sobre beneficios', unit: '%', def: 25, src: 'hipótesis' },
      { k: 'variacionEnergia', label: 'Variación anual del precio de la energía (vacío = inflación)', unit: '% anual', def: null, src: 'sin dato' },
      { k: 'depMercadoPct', label: 'Pérdida anual de valor de mercado (si > 0 sustituye al residual fijo)', unit: '% anual', def: 0, src: 'sin dato' }
    ] }
  ];
  const CAMPOS = SECCIONES.flatMap(s => s.campos);
  const SHARED = {};
  CAMPOS.forEach(c => { SHARED[c.k] = { v: c.def, src: c.src }; });
  const ESCENARIO = { nombre: 'base' };
  const ETQ_ESC = { conservador: 'Conservador', base: 'Base', optimista: 'Optimista' };

  /* ---------- Catálogo de máquinas ---------- */
  let CAT = [];         // {id, marca, modelo, origen, energia, precio, consumoLh, consumoKwh, tph, potencia, peso, tolva, ref}
  const porId = id => CAT.find(m => m.id === id);
  function construirCatalogo(competencia) {
    CAT = [];
    (typeof OL !== 'undefined' ? OL : []).forEach(m => {
      const r = REF[m.model] || null;
      CAT.push({ id: 'OL:' + m.model, marca: 'OLNOVA', modelo: m.model, origen: 'olnova',
        energia: m.drive === 'Eléctrico' ? 'electrico' : 'diesel',
        precio: r ? r.precio : null, consumoLh: r ? r.consumoLh : null, consumoKwh: null,
        tph: r ? r.tph : {}, nota: r && r.nota || '', potencia: m.power_kw, peso: m.weight_kg, tolva: m.hopper_m3, ref: !!r, fuente: m.source || m.url || '' });
    });
    competencia.forEach(c => {
      CAT.push({ id: 'CP:' + c.brand + '|' + c.model, marca: c.brand, modelo: c.model, origen: 'competencia',
        energia: /eléctr|electr/i.test(c.drive || '') ? 'electrico' : 'diesel',
        precio: null, consumoLh: null, consumoKwh: null, tph: {}, nota: '', potencia: c.power_kw, peso: c.weight_kg, tolva: c.hopper_m3, ref: false, parcial: !!c.parcial, fuente: c.source || '' });
    });
  }

  /* ---------- Máquinas seleccionadas (principal + competidores), con sus valores propios ---------- */
  let SEL = [];        // {id, precio, consumoLh, consumoKwh, tph, src:{precio,consumo,tph}}
  function nuevaSeleccion(id) {
    const m = porId(id) || CAT[0];
    const mat = SHARED.material.v;
    const tph = m && m.tph && m.tph[mat] != null ? m.tph[mat] : null;
    return { id: m ? m.id : null, estado: 'nueva', eventos: [], envejecimiento: null, residual: null, evAbierto: false, precio: m ? m.precio : null, consumoLh: m ? m.consumoLh : null, consumoKwh: null,
      tph, src: { precio: m && m.precio != null ? 'referencia comercial' : 'sin dato', consumo: m && m.consumoLh != null ? 'referencia comercial' : 'sin dato',
                  tph: tph != null ? 'referencia comercial' : 'sin dato' } };
  }

  function parametros(sel) {
    const p = {};
    Object.keys(SHARED).forEach(k => { p[k] = SHARED[k].v; });
    const m = porId(sel.id);
    p.energia = m ? m.energia : 'diesel';
    p.precio = sel.precio; p.consumoLh = sel.consumoLh; p.consumoKwh = sel.consumoKwh;
    p.tphEfectivo = sel.tph;
    p.tphNominal = sel.tph;
    p.mantPct = SHARED.mantPct.v; p.mantModo = SHARED.mantModo.v;
    p.financiacion = SHARED.financiacion.v;
    // Enfoque B: la demanda adicional justificada se suma a la base; el enfoque A usa solo la base.
    if (SHARED.enfoque.v === 'B') p.tonAnuales = (+SHARED.tonAnuales.v || 0) + Math.max(0, +SHARED.demandaAdicional.v || 0);
    if (sel.envejecimiento != null) p.envejecimientoMant = sel.envejecimiento;
    if (sel.residual != null) p.residualPct = sel.residual;
    p.eventos = (sel.eventos || []).filter(e => e && e.anio > 0);
    if (sel.estado === 'existente') p.financiacion = 'contado';   // ya en propiedad: su valor de mercado es el coste de oportunidad
    return p;
  }

  /* ---------- Utilidades de interfaz ---------- */
  const BADGE = { 'verificado': 'b-ver', 'referencia comercial': 'b-ref', 'manual': 'b-man', 'hipótesis': 'b-hip', 'sin dato': 'b-sin' };
  const badge = s => `<i class="src ${BADGE[s] || 'b-hip'}">${esc(s)}</i>`;

  function campoHTML(c) {
    const v = SHARED[c.k].v;
    const id = 'f_' + c.k;
    let input;
    if (c.tipo === 'sel') {
      const opts = c.opts.map(o => (Array.isArray(o) ? o : [o, o]));
      input = `<select id="${id}" data-k="${c.k}">${opts.map(([val, txt]) => `<option value="${esc(val)}"${val === v ? ' selected' : ''}>${esc(txt)}</option>`).join('')}</select>`;
    } else if (c.tipo === 'txt') {
      input = `<input id="${id}" data-k="${c.k}" data-txt="1" type="text" value="${v == null ? '' : esc(v)}">`;
    } else if (c.tipo === 'bool') {
      input = `<input type="checkbox" id="${id}" data-k="${c.k}"${v ? ' checked' : ''}>`;
    } else {
      input = `<input id="${id}" data-k="${c.k}" inputmode="decimal" value="${v == null ? '' : esc(v)}">`;
    }
    return `<label class="eco-f"><span>${esc(c.label)} ${badge(SHARED[c.k].src)}</span>${input}${c.unit ? `<small>${esc(c.unit)}</small>` : ''}</label>`;
  }

  function renderFormulario() {
    $('#eco-form').innerHTML = SECCIONES.map(s => `<fieldset><legend>${esc(s.titulo)}</legend><div class="eco-campos">${s.campos.map(campoHTML).join('')}</div></fieldset>`).join('');
  }

  const TIPOS_EV = [['sustitucion', 'Sustitución mayor'], ['reparacion', 'Reparación extraordinaria'], ['parada', 'Parada programada']];
  function eventosHTML(s, i) {
    const n = (s.eventos || []).length;
    const filas = (s.eventos || []).map((e, j) => `<div class="eco-evrow"><input data-maq="${i}" data-ev="${j}" data-k="ev_anio" inputmode="decimal" value="${e.anio == null ? '' : esc(e.anio)}" aria-label="Año" placeholder="Año"><select data-maq="${i}" data-ev="${j}" data-k="ev_tipo" aria-label="Tipo">${TIPOS_EV.map(([v, t]) => `<option value="${v}"${v === e.tipo ? ' selected' : ''}>${t}</option>`).join('')}</select><input data-maq="${i}" data-ev="${j}" data-k="ev_importe" inputmode="decimal" value="${e.importe == null ? '' : esc(e.importe)}" placeholder="€" aria-label="Importe"><input data-maq="${i}" data-ev="${j}" data-k="ev_dias" inputmode="decimal" value="${e.dias == null ? '' : esc(e.dias)}" placeholder="días" aria-label="Días de parada"><button class="del" data-act="quitar-ev" data-i="${i}" data-j="${j}" aria-label="Quitar evento">✕</button></div>`).join('');
    return `<details class="eco-ev"${s.evAbierto || n ? ' open' : ''}><summary>Ciclo de vida: eventos (${n})</summary><p class="eco-nota">Año, tipo, importe (€) y días sin producir. Las paradas restan producción ese año; sustituciones y reparaciones se imputan como coste extraordinario.</p>${filas}<button class="btn" data-act="anadir-ev" data-i="${i}">+ Añadir evento</button></details>`;
  }

  function renderMaquinas() {
    const opts = (sel) => {
      const ol = CAT.filter(m => m.origen === 'olnova');
      const cp = CAT.filter(m => m.origen === 'competencia');
      const op = m => `<option value="${esc(m.id)}"${m.id === sel ? ' selected' : ''}>${esc(m.marca)} · ${esc(m.modelo)}${m.parcial ? ' (datos parciales)' : ''}</option>`;
      return `<optgroup label="OLNOVA">${ol.map(op).join('')}</optgroup><optgroup label="Competencia">${cp.map(op).join('')}</optgroup>`;
    };
    $('#eco-maquinas').innerHTML = SEL.map((s, i) => {
      const m = porId(s.id) || {};
      const elec = m.energia === 'electrico';
      const dato = (lbl, v, u) => `<div class="eco-dato"><span>${lbl}</span><b>${v == null ? '—' : esc(v)}</b>${u ? `<small>${u}</small>` : ''}</div>`;
      return `<div class="eco-maq" data-i="${i}">
        <div class="eco-maq-h"><strong>${i === 0 ? 'Máquina principal' : 'Competidor ' + i}</strong>${i > 0 ? `<button class="btn" data-act="quitar" data-i="${i}" aria-label="Quitar">✕</button>` : ''}</div>
        <label class="eco-f"><span>Modelo</span><select data-maq="${i}" data-k="id">${opts(s.id)}</select></label>
        <label class="eco-f"><span>Estado de la máquina</span><select data-maq="${i}" data-k="estado">${[['nueva', 'Nueva'], ['usada', 'Usada'], ['existente', 'Existente (ya en propiedad)']].map(([v, t]) => `<option value="${v}"${v === s.estado ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <div class="eco-nota">Datos técnicos ${badge('verificado')}</div>
        <div class="eco-datos">${dato('Potencia', m.potencia == null ? null : nf(m.potencia) + ' kW', '')}${dato('Peso', m.peso == null ? null : nf(m.peso) + ' kg')}${dato('Tolva', m.tolva == null ? null : nf(m.tolva, 2) + ' m³')}${dato('Energía', elec ? 'Eléctrica' : 'Diésel')}</div>
        <label class="eco-f"><span>${s.estado === 'existente' ? 'Valor de mercado actual (coste de oportunidad)' : s.estado === 'usada' ? 'Precio de compra (usada)' : 'Precio de adquisición'} ${badge(s.src.precio)}</span><input data-maq="${i}" data-k="precio" inputmode="decimal" value="${s.precio == null ? '' : esc(s.precio)}"><small>€ sin IVA</small></label>
        ${elec
          ? `<label class="eco-f"><span>Consumo eléctrico ${badge(s.src.consumo)}</span><input data-maq="${i}" data-k="consumoKwh" inputmode="decimal" value="${s.consumoKwh == null ? '' : esc(s.consumoKwh)}"><small>kWh/h</small></label>`
          : `<label class="eco-f"><span>Consumo de combustible ${badge(s.src.consumo)}</span><input data-maq="${i}" data-k="consumoLh" inputmode="decimal" value="${s.consumoLh == null ? '' : esc(s.consumoLh)}"><small>l/h</small></label>`}
        <label class="eco-f"><span>Producción efectiva en ${esc(SHARED.material.v)} ${badge(s.src.tph)}</span><input data-maq="${i}" data-k="tph" inputmode="decimal" value="${s.tph == null ? '' : esc(s.tph)}"><small>t/h</small></label>
        <label class="eco-f"><span>Envejecimiento del mantenimiento ${badge(s.envejecimiento == null ? 'hipótesis' : 'manual')}</span><input data-maq="${i}" data-k="envejecimiento" inputmode="decimal" placeholder="${esc(SHARED.envejecimientoMant.v)}" value="${s.envejecimiento == null ? '' : esc(s.envejecimiento)}"><small>% anual · vacío = valor general</small></label>
        <label class="eco-f"><span>Valor residual propio ${badge(s.residual == null ? 'hipótesis' : 'manual')}</span><input data-maq="${i}" data-k="residual" inputmode="decimal" placeholder="${esc(SHARED.residualPct.v)}" value="${s.residual == null ? '' : esc(s.residual)}"><small>% de la inversión · vacío = valor general</small></label>
        ${eventosHTML(s, i)}
        ${s.estado === 'existente' ? '<p class="eco-nota">El precio de compra histórico es un coste hundido y no se usa: solo cuentan el valor de mercado actual y los flujos futuros.</p>' : ''}
        ${m.nota ? `<p class="eco-nota">${esc(m.nota)}</p>` : ''}
      </div>`;
    }).join('') + (SEL.length < MAX_M ? `<button class="btn" data-act="anadir">+ Añadir competidor</button>` : '');
  }

  /* ---------- Resultados ---------- */
  function resultadoDe(sel) {
    const esc_ = Motor.aplicarEscenario(parametros(sel), ESCENARIO.nombre);
    return Motor.calcular(esc_);
  }

  function svgBarras(items) {
    const w = 520, rowH = 26, lab = 210, max = Math.max(1, ...items.map(i => i.v));
    const h = items.length * rowH + 6;
    return `<svg viewBox="0 0 ${w} ${h}" class="eco-svg" role="img" aria-label="Desglose de costes">${items.map((it, i) => {
      const bw = (w - lab - 90) * it.v / max;
      return `<text x="0" y="${i * rowH + 17}" font-size="12">${esc(it.k)}</text><rect x="${lab}" y="${i * rowH + 5}" width="${Math.max(1, bw)}" height="14" rx="2" fill="#ffce00"/><text x="${lab + bw + 6}" y="${i * rowH + 17}" font-size="12">${eur(it.v)}</text>`;
    }).join('')}</svg>`;
  }

  function svgLinea(valores, etiquetas) {
    const w = 520, h = 200, padL = 70, padB = 26, padT = 10;
    const max = Math.max(1, ...valores.map(Math.abs)), min = Math.min(0, ...valores);
    const rango = (max - min) || 1;
    const x = i => padL + (w - padL - 10) * i / Math.max(1, valores.length - 1);
    const y = v => padT + (h - padT - padB) * (1 - (v - min) / rango);
    const pts = valores.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" class="eco-svg" role="img" aria-label="Flujo de caja acumulado">
      <line x1="${padL}" x2="${w - 10}" y1="${y(0)}" y2="${y(0)}" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="4 4"/>
      <polyline points="${pts}" fill="none" stroke="#191919" stroke-width="2.5"/>
      ${valores.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="#ffce00" stroke="#191919"/><text x="${x(i)}" y="${h - 8}" font-size="11" text-anchor="middle">${esc(etiquetas[i])}</text>`).join('')}
      <text x="4" y="${y(max) + 4}" font-size="11">${eur(max)}</text><text x="4" y="${y(min) + 4}" font-size="11">${eur(min)}</text></svg>`;
  }

  function tarjeta(lbl, val, nota) {
    return `<div class="eco-kpi"><span>${lbl}</span><b>${val}</b>${nota ? `<small>${nota}</small>` : ''}</div>`;
  }

  /* ---------- Sensibilidad: tornado, umbrales y curva ---------- */
  const SENS = { metrica: 'van', variacion: 0.1 };
  const FMT_M = { van: eur, ebitda: eur, tcoTon: v => eur2(v) + '/t', roi: porc };
  const ETQ_M = { van: 'VAN', ebitda: 'EBITDA anual (año 1)', tcoTon: 'TCO por tonelada', roi: 'ROI contable' };

  function svgTornado(sens) {
    const fm = FMT_M[sens.metrica];
    const w = 560, rowH = 30, lab = 190, centro = lab + (w - lab) / 2;
    const maxD = Math.max(1e-9, ...sens.filas.flatMap(f => [Math.abs(f.bajo - sens.base), Math.abs(f.alto - sens.base)]));
    const esc_ = (w - lab) / 2 - 62;
    const mejor = d => (sens.metrica === 'tcoTon' ? d < 0 : d > 0);
    const h = sens.filas.length * rowH + 22;
    const pc = nf(sens.variacion * 100);
    const barras = sens.filas.map((f, i) => {
      const y = 20 + i * rowH;
      const dl = f.bajo - sens.base, dh = f.alto - sens.base;
      const seg = (d, etq) => {
        const ancho = Math.max(1, Math.abs(d) / maxD * esc_);
        const x = d < 0 ? centro - ancho : centro;
        const col = mejor(d) ? '#2e7d32' : '#c62828';
        const tx = d < 0 ? centro - ancho - 4 : centro + ancho + 4;
        return `<rect x="${x}" y="${y}" width="${ancho}" height="18" fill="${col}"><title>${esc(etq)}: ${esc(fm(sens.base + d))}</title></rect><text x="${tx}" y="${y + 13}" font-size="10.5" text-anchor="${d < 0 ? 'end' : 'start'}">${esc(fm(sens.base + d))}</text>`;
      };
      return `<text x="0" y="${y + 13}" font-size="12">${esc(f.label)}</text>${seg(dl, '−' + pc + ' %')}${seg(dh, '+' + pc + ' %')}`;
    }).join('');
    return `<svg viewBox="0 0 ${w} ${h}" class="eco-svg" style="max-width:640px" role="img" aria-label="Gráfico tornado de sensibilidad">
      <text x="${centro}" y="11" font-size="11" text-anchor="middle">Caso base: ${esc(fm(sens.base))}</text>
      <line x1="${centro}" x2="${centro}" y1="14" y2="${h}" stroke="currentColor" stroke-opacity=".5"/>${barras}</svg>`;
  }

  function svgCurva(puntos, xEtq, fm) {
    const pts = puntos.filter(q => q.y != null);
    if (pts.length < 2) return '<p class="eco-nota">Sin datos suficientes para la curva.</p>';
    const w = 520, h = 200, padL = 80, padB = 28, padT = 10;
    const xs = pts.map(q => q.x), ys = pts.map(q => q.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(0, ...ys), y1 = Math.max(0, ...ys);
    const X = v => padL + (w - padL - 12) * (v - x0) / ((x1 - x0) || 1);
    const Y = v => padT + (h - padT - padB) * (1 - (v - y0) / ((y1 - y0) || 1));
    const l = pts.map(q => `${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" class="eco-svg" role="img" aria-label="Curva de sensibilidad">
      <line x1="${padL}" x2="${w - 12}" y1="${Y(0)}" y2="${Y(0)}" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="4 4"/>
      <polyline points="${l}" fill="none" stroke="#191919" stroke-width="2.5"/>
      ${pts.map(q => `<circle cx="${X(q.x)}" cy="${Y(q.y)}" r="3.5" fill="#ffce00" stroke="#191919"/>`).join('')}
      <text x="${padL}" y="${h - 8}" font-size="11">${nf(x0)}</text><text x="${w - 12}" y="${h - 8}" font-size="11" text-anchor="end">${nf(x1)}</text>
      <text x="${(padL + w) / 2}" y="${h - 8}" font-size="11" text-anchor="middle">${esc(xEtq)}</text>
      <text x="4" y="${Y(y1) + 4}" font-size="11">${esc(fm(y1))}</text><text x="4" y="${Y(y0) + 4}" font-size="11">${esc(fm(y0))}</text></svg>`;
  }

  function sensibilidadHTML(sel) {
    const p = Motor.aplicarEscenario(parametros(sel), ESCENARIO.nombre);
    const sens = Motor.sensibilidad(p, { variacion: SENS.variacion, metrica: SENS.metrica });
    const ctl = `<div class="ctl eco-barra"><label>Métrica<select id="eco-sens-m">${Object.keys(ETQ_M).map(k => `<option value="${k}"${k === SENS.metrica ? ' selected' : ''}>${ETQ_M[k]}</option>`).join('')}</select></label><label>Variación de cada variable<select id="eco-sens-v">${[0.05, 0.1, 0.2, 0.3].map(v => `<option value="${v}"${v === SENS.variacion ? ' selected' : ''}>±${v * 100} %</option>`).join('')}</select></label></div>`;
    if (!sens.ok) return `<h3>Sensibilidad</h3><p class="eco-nota">Completa los datos obligatorios para calcularla.</p>`;
    const cap = Motor.horas(p).cap;
    const tMin = Motor.umbral(p, 'tonAnuales', { lo: 1, hi: Math.max(2, cap) });
    const fMax = p.energia === 'electrico' ? null : Motor.umbral(p, 'precioCombustible', { lo: 0.01, hi: Math.max(60, pos0(p.precioCombustible) * 20) });
    const sMin = Motor.umbral(p, 'precioServicio', { lo: 0.01, hi: Math.max(100, pos0(p.precioServicio) * 10) });
    const tph = pos0(p.tphEfectivo);
    const costeMaxT = fMax != null && tph > 0 ? fMax * pos0(p.consumoLh) / tph : null;
    const no = 'no existe en el rango razonable';
    const curva = Motor.curva(p, 'tonAnuales', { metrica: 'van', puntos: 9, rango: [0.2, Math.max(0.3, Math.min(1.5, cap / Math.max(1, pos0(p.tonAnuales))))] });
    return `<h3>Sensibilidad y umbrales</h3>
      <p class="eco-nota">Cada variable se mueve por separado manteniendo el resto. Verde: mejora la métrica; rojo: la empeora. Mide sensibilidad, no probabilidad.</p>
      ${ctl}${svgTornado(sens)}
      <div class="eco-kpis">
        ${tarjeta('Toneladas mínimas anuales (VAN = 0)', tMin == null ? no : nf(tMin) + ' t/año', 'Por debajo la inversión no se recupera')}
        ${tarjeta('Precio máximo del combustible (VAN = 0)', fMax == null ? (p.energia === 'electrico' ? 'No aplica' : no) : nf(fMax, 2) + ' €/l', 'Con el resto de hipótesis')}
        ${tarjeta('Coste energético máximo por tonelada', costeMaxT == null ? '—' : eur2(costeMaxT) + '/t', 'Combustible máximo × consumo / producción')}
        ${tarjeta('Precio mínimo del servicio (VAN = 0)', sMin == null ? no : eur2(sMin) + '/t', 'Para recuperar la inversión en el horizonte')}
      </div>
      <h3>Curva del VAN según las toneladas anuales</h3>${svgCurva(curva, 'toneladas anuales tratadas', eur)}`;
  }
  const pos0 = x => (typeof x === 'number' && isFinite(x) ? Math.max(0, x) : 0);
  const nombreMaq = s => { const m = porId(s.id) || {}; return (m.modelo || '').toUpperCase().startsWith((m.marca || '').toUpperCase()) ? m.modelo : (m.marca || '') + ' ' + (m.modelo || ''); };

  const ETQ_FIN = { contado: 'Compra al contado', prestamo: 'Préstamo', leasing: 'Leasing', renting: 'Renting / alquiler' };
  const COL_FIN = { contado: '#191919', prestamo: '#e87722', leasing: '#2a7fba', renting: '#2e9e5b' };

  function svgMulti(series, etiquetas) {
    const w = 520, h = 230, padL = 78, padB = 26, padT = 10;
    const todos = series.flatMap(s => s.v);
    const max = Math.max(1, ...todos), min = Math.min(0, ...todos), rango = (max - min) || 1;
    const x = i => padL + (w - padL - 10) * i / Math.max(1, etiquetas.length - 1);
    const y = v => padT + (h - padT - padB) * (1 - (v - min) / rango);
    return `<svg viewBox="0 0 ${w} ${h}" class="eco-svg" role="img" aria-label="Flujo de caja acumulado del accionista por forma de adquisición">
      <line x1="${padL}" x2="${w - 10}" y1="${y(0)}" y2="${y(0)}" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="4 4"/>
      ${series.map(s => `<polyline points="${s.v.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}" fill="none" stroke="${s.c}" stroke-width="2.4"/>`).join('')}
      ${etiquetas.map((e, i) => `<text x="${x(i)}" y="${h - 8}" font-size="11" text-anchor="middle">${esc(e)}</text>`).join('')}
      <text x="4" y="${y(max) + 4}" font-size="11">${eur(max)}</text><text x="4" y="${y(min) + 4}" font-size="11">${eur(min)}</text></svg>
      <div class="eco-leyenda">${series.map(s => `<span><i style="background:${s.c}"></i>${esc(s.n)}</span>`).join('')}</div>`;
  }

  function enfoqueHTML() {
    const tit = '<h3>Enfoque de demanda: fija o potencial productivo</h3>';
    const base0 = +SHARED.tonAnuales.v || 0, add0 = Math.max(0, +SHARED.demandaAdicional.v || 0);
    const filas = SEL.map(s => {
      const pb = Object.assign({}, parametros(s), { tonAnuales: base0 });
      const pt = Object.assign({}, parametros(s), { tonAnuales: base0 + add0 });
      const A = Motor.aplicarEscenario(pb, ESCENARIO.nombre), T = Motor.aplicarEscenario(pt, ESCENARIO.nombre);
      const e = Motor.enfoqueDemanda(A, Math.max(0, T.tonAnuales - A.tonAnuales));
      return { s, e, n: nombreMaq(s) };
    });
    const ok = filas.filter(f => f.e.ok);
    if (!ok.length) return tit + '<p class="eco-nota">Complete los datos obligatorios de al menos una máquina para ver el enfoque de demanda.</p>';
    const sinJust = add0 > 0 && !String(SHARED.justificacionDemanda.v || '').trim();
    const aviso = sinJust ? '<div class="eco-aviso"><strong>Demanda adicional sin justificar.</strong> Indique de dónde sale (cliente, contrato, oferta). Mientras no esté justificada, no debe presentarse como ingreso al cliente.</div>' : '';
    const activo = SHARED.enfoque.v === 'B' ? 'B (potencial productivo)' : 'A (demanda fija)';
    const cab = filas.map(f => `<th>${esc(f.n)}</th>`).join('');
    const fila = (l, fn) => `<tr><th>${l}</th>${filas.map(f => `<td>${f.e.ok ? fn(f.e) : '<span class="eco-falta">Faltan datos</span>'}</td>`).join('')}</tr>`;
    const conIng = ok.some(f => f.e.conIngresos);
    const mA = conIng ? ok.slice().sort((a, b) => b.e.vanA - a.e.vanA)[0] : null, mB = conIng ? ok.slice().sort((a, b) => b.e.vanB - a.e.vanB)[0] : null;
    let concl = '';
    if (!conIng) concl = '<p class="eco-nota">Sin precio de venta del servicio no hay ingresos y el enfoque B no aporta nada que comparar: indíquelo para ver el efecto.</p>';
    else if (add0 === 0) concl = '<p>No se ha declarado demanda adicional, así que <strong>B coincide con A</strong>: poder triturar más no genera ingresos por sí solo. La capacidad ociosa y el VAN a plena capacidad se muestran abajo como información, sin contabilizarse.</p>';
    else concl = `<p>Con ${nf(add0)} t/año de demanda adicional${sinJust ? ' (sin justificar)' : ''}: ${mA === mB ? `la de mayor VAN no cambia (<strong>${esc(mA.n)}</strong>)` : `la de mayor VAN pasa de <strong>${esc(mA.n)}</strong> (enfoque A) a <strong>${esc(mB.n)}</strong> (enfoque B)`}.</p>`;
    return `${tit}
      <p class="eco-nota">A: todas las máquinas procesan la misma demanda base (${nf(base0)} t/año), si tienen capacidad. B: cada máquina puede tratar hasta su capacidad, pero <b>solo se contabilizan ingresos por la demanda adicional que usted declare y justifique</b>; no se asignan ingresos ficticios por poder triturar más. Enfoque aplicado a los resultados de arriba: <b>${activo}</b>.</p>
      ${aviso}${concl}
      <div class="eco-tabla"><table><thead><tr><th>Concepto</th>${cab}</tr></thead><tbody>
        ${fila('Capacidad efectiva anual', e => nf(e.cap) + ' t')}
        ${fila('Toneladas tratadas · enfoque A', e => nf(e.tratA) + ' t')}
        ${fila('Toneladas tratadas · enfoque B', e => nf(e.tratB) + ' t')}
        ${fila('Ocupación de la máquina · A / B', e => `${porc(e.ocupacionA)} / ${porc(e.ocupacionB)}`)}
        ${fila('Capacidad ociosa · B', e => nf(e.ociosaB) + ' t')}
        ${fila('Demanda no atendida · B', e => e.noAtendidaB > 0 ? `<span class="eco-falta">${nf(e.noAtendidaB)} t</span>` : '0 t')}
        ${fila('Ingresos adicionales (año 1) · B − A', e => eur(e.ingresosAdicionales))}
        ${conIng ? fila('VAN · enfoque A', e => eur(e.vanA)) : ''}
        ${conIng ? fila('VAN · enfoque B', e => `<b>${eur(e.vanB)}</b>`) : ''}
        ${conIng ? fila('Diferencia de VAN (B − A)', e => eur(e.deltaVan)) : ''}
        ${fila('Demanda adicional necesaria para ocupar la máquina', e => nf(e.necesariaParaOcupar) + ' t')}
        ${conIng ? fila('VAN a plena capacidad (hipotético, no contabilizado)', e => `<i>${eur(e.vanPleno)}</i>`) : ''}
      </tbody></table></div>
      <p class="eco-nota">«Plena capacidad» solo indica el techo teórico si existiera demanda para ocupar la máquina: no es una previsión ni se incluye en el resultado B.</p>`;
  }

  function comprarAlquilarHTML() {
    const s = SEL[0];
    if (!s) return '';
    const tit = '<h3>Comprar o alquilar</h3>';
    if (s.estado === 'existente') return tit + '<p class="eco-nota">La máquina principal ya está en propiedad. Para decidir si cambiarla use el análisis de sustitución; para esta comparación marque la máquina principal como nueva o usada.</p>';
    const p = Motor.aplicarEscenario(parametros(s), ESCENARIO.nombre);
    const c = Motor.compararFinanciacion(p);
    const ok = c.filas.filter(f => f.ok);
    if (!ok.length) return tit + `<div class="eco-aviso eco-err"><strong>Faltan datos para comparar:</strong><ul>${[...new Set(c.filas.flatMap(f => f.errores))].map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
    const nombre = nombreMaq(s);
    const cab = ok.map(f => `<th>${ETQ_FIN[f.tipo]}</th>`).join('');
    const fila = (l, fn) => `<tr><th>${l}</th>${ok.map(f => `<td>${fn(f)}</td>`).join('')}</tr>`;
    const mejor = (arr, fn, asc) => arr.slice().sort((a, b) => asc ? fn(a) - fn(b) : fn(b) - fn(a))[0];
    const conIng = p.precioServicio > 0;
    const best = conIng ? mejor(ok, f => f.van, false) : mejor(ok, f => f.tco, true);
    const concl = conIng
      ? `Por VAN del accionista resulta mejor: <strong>${ETQ_FIN[best.tipo]}</strong> (${eur(best.van)}).`
      : `Sin precio de venta del servicio solo se compara el coste: menor TCO con <strong>${ETQ_FIN[best.tipo]}</strong> (${eur(best.tco)}).`;
    const sinRent = !c.tieneRenting
      ? `<p class="eco-nota">No se ha indicado la <strong>cuota anual de renting o alquiler</strong> (campo «Cuota anual de renting o alquiler operativo», en Financiación). Abajo se calcula la cuota máxima que haría igual de rentable el alquiler.</p>` : '';
    const eq = c.equilibrio.map(e => `<tr><th>Frente a ${ETQ_FIN[e.contra].toLowerCase()}</th><td>${e.porVan == null ? 'No hay cuota en el rango razonable' : eur(e.porVan) + '/año'}</td><td>${e.porTco == null ? '—' : eur(e.porTco) + '/año'}</td></tr>`).join('');
    const etiq = ['Inicio'].concat(Array.from({ length: ok[0].acumulado.length - 1 }, (_, i) => 'Año ' + (i + 1)));
    return `${tit}
      <p class="eco-nota">Mismas condiciones de trabajo para <b>${esc(nombre)}</b>. Se comparan los flujos del accionista: entrada, cuotas, intereses e impuestos incluidos. Los importes no incluyen IVA.</p>
      ${sinRent}
      <p>${concl}</p>
      <div class="eco-tabla"><table><thead><tr><th>Concepto</th>${cab}</tr></thead><tbody>
        ${fila('Desembolso inicial', f => eur(f.desembolsoInicial))}
        ${fila('Pago anual (año 1)', f => eur(f.pagoAnual1))}
        ${fila('Pagos totales en el horizonte', f => eur(f.pagosTotales))}
        ${fila('Coste financiero total', f => eur(f.costeFinanciero))}
        ${fila('Valor de venta al final', f => eur(f.valorFinal))}
        ${fila('OPEX año 1 (incl. cuota de renting)', f => eur(f.opexAnio1))}
        ${fila('EBITDA año 1', f => eur(f.ebitdaAnio1))}
        ${fila('TCO', f => eur(f.tco))}
        ${fila('TCO por tonelada', f => eur2(f.tcoTon) + '/t')}
        ${conIng ? fila('VAN del accionista', f => `<b>${eur(f.van)}</b>`) : ''}
        ${conIng ? fila('TIR del accionista', f => f.desembolsoInicial <= 0 ? 'Sin inversión inicial' : f.tir == null ? 'Sin solución' : porc(f.tir)) : ''}
        ${conIng ? fila('Payback', f => f.desembolsoInicial <= 0 ? 'Sin inversión inicial' : anios(f.payback)) : ''}
        ${fila('Flujo acumulado final', f => eur(f.acumuladoFinal))}
      </tbody></table></div>
      ${svgMulti(ok.map(f => ({ n: ETQ_FIN[f.tipo], c: COL_FIN[f.tipo], v: f.acumulado })), etiq)}
      <h4>Cuota anual de renting que iguala a la compra</h4>
      <div class="eco-tabla"><table><thead><tr><th>Comparación</th><th>Iguala el VAN</th><th>Iguala el TCO</th></tr></thead><tbody>${eq}</tbody></table></div>
      <p class="eco-nota">Si la cuota ofrecida es inferior, el renting resulta más rentable que esa forma de compra; si es superior, resulta peor. Criterios y límites: en renting la cuota es gasto operativo, sin valor residual ni inversión; en leasing se paga la opción de compra y no se valora la venta posterior de la máquina (criterio prudente); el tratamiento contable real depende del contrato. Compare también liquidez, mantenimiento incluido y condiciones de fin de contrato.</p>`;
  }

  function sustitucionHTML() {
    const ia = SEL.findIndex(s => s.estado === 'existente');
    const ib = SEL.findIndex((s, i) => i !== ia && s.estado !== 'existente');
    if (ia < 0 || ib < 0) return `<h3>Sustitución del equipo actual</h3><p class="eco-nota">Para analizar cuándo compensa sustituir: marque una máquina como «Existente» (con su valor de mercado actual) y añada otra «Nueva» o «Usada» con la que compararla.</p>`;
    const pA = Motor.aplicarEscenario(parametros(SEL[ia]), ESCENARIO.nombre), pB = Motor.aplicarEscenario(parametros(SEL[ib]), ESCENARIO.nombre);
    const r = Motor.sustitucion(pA, pB);
    const nA = nombreMaq(SEL[ia]), nB = nombreMaq(SEL[ib]);
    if (!r.ok) return `<h3>Sustitución del equipo actual</h3><div class="eco-aviso eco-err"><strong>Faltan datos para comparar:</strong><ul>${[...new Set(r.errores)].map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
    const mejor = r.mejorY;
    const concl = mejor == null
      ? `Con estos datos <strong>no compensa sustituir</strong> ${esc(nA)} por ${esc(nB)} dentro del horizonte: mantener la actual da mejor VAN en todos los años.`
      : (mejor === 0 ? `Compensa sustituir <strong>ahora</strong> ${esc(nA)} por ${esc(nB)}.` : `El mejor momento para sustituir ${esc(nA)} por ${esc(nB)} es el <strong>año ${mejor}</strong>.`);
    const filas = r.filas.map(f => `<tr${f.Y === mejor ? ' style="font-weight:700"' : ''}><td>${f.Y === 0 ? 'Hoy (año 0)' : 'Año ' + f.Y}</td><td>${eur(f.van)}</td><td>${eur(f.delta)}</td></tr>`).join('');
    const ahorro = r.ahorroAcumulado.length ? r.ahorroAcumulado[r.ahorroAcumulado.length - 1] : null;
    return `<h3>Sustitución del equipo actual</h3>
      <p class="eco-nota">Actual: <b>${esc(nA)}</b> (valor de mercado ${eur(pA.precio)}) · Sustituta: <b>${esc(nB)}</b>. Análisis incremental: solo cuentan los flujos futuros y el valor de venta; el precio de compra histórico es un coste hundido.</p>
      <p>${concl}</p>
      <div class="eco-kpis">
        ${tarjeta('VAN de mantener la actual', eur(r.vanKeep), 'Hasta el final del horizonte')}
        ${tarjeta('VAN incremental de sustituir hoy', eur(r.incremental.van), 'Sustituir hoy − mantener')}
        ${tarjeta('TIR incremental', r.incremental.tir == null ? 'Sin solución' : porc(r.incremental.tir), 'De la inversión adicional')}
        ${tarjeta('Payback incremental', anios(r.incremental.payback), 'Años hasta recuperar lo invertido de más')}
        ${tarjeta('Ahorro acumulado de OPEX', eur(ahorro), 'Actual − sustituta, sin descontar')}
      </div>
      <div class="eco-tabla"><table><thead><tr><th>Año de sustitución</th><th>VAN del plan</th><th>Diferencia frente a mantener</th></tr></thead><tbody>${filas}</tbody></table></div>
      ${svgCurva(r.filas.map(f => ({ x: f.Y, y: f.delta })), 'año de sustitución (diferencia de VAN frente a mantener)', eur)}
      <p class="eco-nota">La sustituta se valora en precios del año de compra, sin inflación acumulada hasta entonces; no se consideran impuestos sobre la venta de la actual.</p>`;
  }

  function ivaHTML(r) {
    const v = r.iva;
    if (!v || !(v.pct > 0)) return '<p class="eco-nota">IVA no modelado (tipo 0 %): los importes se entienden sin IVA.</p>';
    const recP = nf(v.recuperable * 100, 1);
    const cuerpo = v.noRecuperableTasa > 0
      ? `<div class="eco-kpis">
          ${tarjeta('IVA no recuperable en la inversión', eur(v.inversionNoRecuperable), 'Coste adicional de la compra: se amortiza')}
          ${tarjeta('IVA no recuperable en el OPEX (año 1)', eur(v.opexNoRecuperableAnio1), 'Sobre los gastos sujetos a IVA')}
          ${tarjeta('IVA a adelantar (caja)', eur(v.necesidadCaja), 'Solo la parte recuperable, ' + nf(v.desfaseMeses) + ' meses')}
        </div><p class="eco-nota">Con el ${recP} % del IVA recuperable, la parte no recuperable (${nf(v.noRecuperableTasa * 100, 1)} % de los importes sujetos) se trata como <strong>coste</strong> y ya está incluida en la inversión, el OPEX, el EBITDA, el VAN y el TCO.</p>`
      : `<div class="eco-kpis">${tarjeta('IVA a adelantar (caja)', eur(v.necesidadCaja), 'Hasta la devolución, ' + nf(v.desfaseMeses) + ' meses')}</div><p class="eco-nota">El IVA es totalmente recuperable: <strong>no es un coste</strong> y no altera el resultado. Solo obliga a anticipar esa caja; si le supone financiación, añádala en el capital circulante.</p>`;
    return `<h3>IVA</h3>${cuerpo}<p class="eco-nota">Los importes de entrada son sin IVA, con ${nf(v.pct * 100, 1)} % de IVA. Quedan exentos de IVA: mano de obra, seguros y personal fijo. El IVA repercutido de las ventas se traslada al cliente y no afecta al resultado. En compra el IVA se paga al adquirir; en leasing y renting, en cada cuota.</p>`;
  }

  function renderResultados() {
    const s = SEL[0];
    const r = resultadoDe(s);
    const box = $('#eco-res');
    if (!r.ok) {
      box.innerHTML = `<div class="eco-aviso eco-err"><strong>Faltan datos para calcular:</strong><ul>${r.errores.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
      return;
    }
    const I = r.indicadores, h = r.horas;
    const kpi = [
      tarjeta('Coste total por tonelada', eur2(I.opexPorTonelada) + ' /t', 'OPEX anual / toneladas tratadas'),
      tarjeta('EBITDA anual (año 1)', eur(I.ebitdaAnio1), 'Ingresos − OPEX; sin amortización, intereses ni impuestos'),
      tarjeta('Margen EBITDA', porc(I.margenEbitda), 'EBITDA / ingresos del servicio'),
      tarjeta('ROI contable', porc(I.roi), 'Beneficio neto medio anual / inversión inicial'),
      tarjeta('Payback simple', anios(I.payback), 'Años hasta recuperar la inversión (flujo del proyecto)'),
      tarjeta('VAN', eur(I.van), 'Al ' + nf(SHARED.tasaDescuento.v, 1) + ' % (hipótesis)'),
      tarjeta('TIR del proyecto', I.tir == null ? 'Sin solución' : porc(I.tir), 'Tasa que anula el VAN'),
      tarjeta('TCO por tonelada', eur2(I.tcoTon) + ' /t', 'OPEX + financieros + amortización − residual')
    ].join('');
    const horasHTML = `<div class="eco-horas"><div><span>Programadas</span><b>${nf(h.hs)} h</b></div><div><span>Disponibles</span><b>${nf(h.ha)} h</b></div><div><span>Productivas (capacidad)</span><b>${nf(h.hp)} h</b></div><div><span>Operadas (demanda)</span><b>${nf(h.hUso)} h</b></div><div><span>Capacidad anual</span><b>${nf(h.cap)} t</b></div><div><span>Toneladas tratadas</span><b>${nf(h.trat)} t</b></div></div>`;
    const lin = r.opex.lineas.filter(l => l.importe > 0).map(l => ({ k: l.concepto, v: l.importe }));
    const filas = r.anios.map(a => `<tr><td>${a.t}</td><td>${eur(a.ingresos)}</td><td>${eur(a.opex)}</td><td>${eur(a.ebitda)}</td><td>${eur(a.dep)}</td><td>${eur(a.intereses + a.comisiones)}</td><td>${eur(a.bn)}</td><td>${eur(a.flujoProyecto)}</td></tr>`).join('');
    const acum = I.flujoAcumulado;
    const etiq = acum.map((_, i) => (i === 0 ? 'Año 0' : 'Año ' + i));
    box.innerHTML = `
      ${r.avisos.length ? `<div class="eco-aviso">${r.avisos.map(a => `<p>⚠ ${esc(a)}</p>`).join('')}</div>` : ''}
      <p class="eco-esc">Escenario activo: <strong>${ETQ_ESC[ESCENARIO.nombre]}</strong>. Resultados orientativos, no previsiones garantizadas.</p>
      ${horasHTML}
      <div class="eco-kpis">${kpi}</div>
      ${ivaHTML(r)}
      <h3>Desglose del OPEX del año 1</h3>
      <p class="eco-nota">Coste por hora programada: <b>${eur2(I.opexPorHoraProgramada)}</b> · por hora operada: <b>${eur2(I.opexPorHoraOperada)}</b> · energía: <b>${eur2(I.energiaPorTonelada)}/t</b> · OPEX anual: <b>${eur(r.opex.total)}</b> (variable ${eur(r.opex.variable)} · fijo ${eur(r.opex.fijo)})</p>
      ${svgBarras(lin)}
      <h3>Flujo de caja acumulado del proyecto</h3>
      ${svgLinea(acum, etiq)}
      <h3>Evolución anual</h3>
      <div class="eco-tabla"><table><thead><tr><th>Año</th><th>Ingresos</th><th>OPEX</th><th>EBITDA</th><th>Amortiz.</th><th>Gasto fin.</th><th>Beneficio neto</th><th>Flujo proyecto</th></tr></thead><tbody>${filas}</tbody></table></div>
      <p class="eco-nota">Punto de equilibrio operativo: <b>${I.puntoEquilibrio == null ? '—' : nf(I.puntoEquilibrio) + ' t/año'}</b> · con amortización e intereses: <b>${I.puntoEquilibrioAmortizacion == null ? '—' : nf(I.puntoEquilibrioAmortizacion) + ' t/año'}</b></p>
      ${sensibilidadHTML(s)}
      ${enfoqueHTML()}
      ${comprarAlquilarHTML()}
      ${sustitucionHTML()}`;
  }

  /* ---------- Comparador de hasta cinco máquinas (misma demanda y mismas condiciones) ---------- */
  function renderComparador() {
    const res = SEL.map(s => ({ s, r: resultadoDe(s), m: porId(s.id) || {} }));
    const cab = res.map(x => `<th>${esc(x.m.marca || '')}<br>${esc(x.m.modelo || '')}</th>`).join('');
    const fila = (lbl, f) => `<tr><th>${lbl}</th>${res.map(x => `<td>${x.r.ok ? f(x.r, x) : '<span class="eco-falta">Faltan datos</span>'}</td>`).join('')}</tr>`;
    const I = x => x.indicadores;
    const filas = [
      fila('Precio de adquisición', r => eur(r.inversion.total)),
      fila('Producción efectiva', r => nf(r.horas.cap / Math.max(1, r.horas.hp), 0) + ' t/h'),
      fila('Horas necesarias para la demanda', r => r.horas.hNec == null ? '—' : nf(r.horas.hNec) + ' h'),
      fila('Coste energético por tonelada', r => eur2(I(r).energiaPorTonelada) + ' /t'),
      fila('Mantenimiento anual (año 1)', r => eur(r.opex.lineas.filter(l => /^Mantenimiento|^Contrato/.test(l.concepto)).reduce((s, l) => s + l.importe, 0))),
      fila('OPEX por tonelada', r => eur2(I(r).opexPorTonelada) + ' /t'),
      fila('TCO por tonelada', r => eur2(I(r).tcoTon) + ' /t'),
      fila('EBITDA anual (año 1)', r => eur(I(r).ebitdaAnio1)),
      fila('Margen EBITDA', r => porc(I(r).margenEbitda)),
      fila('VAN', r => eur(I(r).van)),
      fila('TIR del proyecto', r => I(r).tir == null ? 'Sin solución' : porc(I(r).tir)),
      fila('ROI contable', r => porc(I(r).roi)),
      fila('Payback simple', r => anios(I(r).payback)),
      fila('Gasto financiero total', r => eur(r.anios.reduce((s, a) => s + a.intereses + a.comisiones, 0))),
      fila('Flujo acumulado al final', r => eur(I(r).flujoAcumulado[I(r).flujoAcumulado.length - 1])),
      fila('Valor residual al final', r => eur(r.financiacion.venta)),
      fila('IVA no recuperable (inversión + OPEX año 1)', r => (r.iva && r.iva.noRecuperableTasa > 0 ? eur(r.iva.inversionNoRecuperable + r.iva.opexNoRecuperableAnio1) : 'Sin coste de IVA')),
      fila('Estado de la máquina', (r, x) => ({ nueva: 'Nueva', usada: 'Usada', existente: 'Existente' }[x.s.estado] || 'Nueva')),
      fila('Costes extraordinarios en el horizonte', r => eur(r.anios.reduce((s, a) => s + a.extra, 0))),
      fila('Capacidad frente a demanda', r => r.horas.insuficiente ? '<span class="eco-falta">No alcanza</span>' : 'Suficiente')
    ].join('');
    const avisoIns = res.some(x => x.r.ok && x.r.horas.insuficiente);
    $('#eco-cmp').innerHTML = `<div class="eco-tabla"><table class="eco-cmp"><thead><tr><th>Concepto</th>${cab}</tr></thead><tbody>${filas}</tbody></table></div>
      ${avisoIns ? '<p class="eco-aviso">⚠ Alguna máquina no alcanza la demanda anual: sus ingresos se limitan a la capacidad disponible.</p>' : ''}
      <p class="eco-nota">Todas las máquinas se comparan con la misma demanda y condiciones de trabajo. Los ingresos solo se cuentan hasta la demanda disponible.</p>`;
  }

  function renderTodo() {
    renderMaquinas();
    renderResultados();
    renderComparador();
  }

  /* ---------- Guardar, cargar y duplicar simulaciones (localStorage, con respaldo si el navegador lo bloquea) ---------- */
  const CLAVE = 'olnova.analisis.v1';
  function leerSims() { try { return JSON.parse(localStorage.getItem(CLAVE) || '[]'); } catch (e) { return []; } }
  function escribirSims(a) { try { localStorage.setItem(CLAVE, JSON.stringify(a)); return true; } catch (e) { return false; } }
  function estadoActual() {
    return { shared: Object.fromEntries(Object.keys(SHARED).map(k => [k, SHARED[k]])), sel: SEL.map(s => ({ ...s })), escenario: ESCENARIO.nombre };
  }
  function aplicarEstado(e) {
    Object.keys(SHARED).forEach(k => { if (e.shared && e.shared[k]) SHARED[k] = { ...e.shared[k] }; });
    SEL = (e.sel || []).slice(0, MAX_M).map(s => ({ ...s }));
    ESCENARIO.nombre = e.escenario || 'base';
    renderFormulario(); renderTodo(); actualizarListaSims();
  }
  function actualizarListaSims() {
    const sims = leerSims();
    $('#eco-sims').innerHTML = `<option value="">— Simulaciones guardadas (${sims.length}) —</option>` + sims.map((s, i) => `<option value="${i}">${esc(s.nombre)} · ${esc(s.fecha)}</option>`).join('');
  }

  /* ---------- Eventos ---------- */
  function onChange(e) {
    const t = e.target;
    if (t.dataset.maq != null) {
      const i = +t.dataset.maq, s = SEL[i];
      if (t.dataset.k === 'id') {
        const n = nuevaSeleccion(t.value);
        SEL[i] = n;
        renderMaquinas(); renderResultados(); renderComparador();
        return;
      }
      const k = t.dataset.k;
      const v = leer(t);
      if (k === 'estado') { s.estado = t.value; renderMaquinas(); renderResultados(); renderComparador(); return; }
      if (k === 'envejecimiento') s.envejecimiento = v;
      if (k === 'residual') s.residual = v;
      if (k.startsWith('ev_')) { const e = s.eventos[+t.dataset.ev]; const f = k.slice(3); if (e) e[f] = f === 'tipo' ? t.value : v; }
      if (k === 'precio') { s.precio = v; s.src.precio = 'manual'; }
      if (k === 'consumoLh') { s.consumoLh = v; s.src.consumo = 'manual'; }
      if (k === 'consumoKwh') { s.consumoKwh = v; s.src.consumo = 'manual'; }
      if (k === 'tph') { s.tph = v; s.src.tph = 'manual'; }
      renderResultados(); renderComparador();
      return;
    }
    if (t.dataset.k) {
      const k = t.dataset.k;
      if (t.type === 'checkbox') SHARED[k] = { v: t.checked, src: 'manual' };
      else if (t.tagName === 'SELECT') SHARED[k] = { v: t.value, src: 'manual' };
      else if (t.dataset.txt) SHARED[k] = { v: t.value, src: 'manual' };
      else {
        const v = leer(t);
        SHARED[k] = { v, src: 'manual' };
      }
      if (k === 'material') {
        SEL.forEach(s => {
          const m = porId(s.id) || {};
          if (s.src.tph === 'manual') return;
          const v = m.tph && m.tph[t.value] != null ? m.tph[t.value] : null;
          s.tph = v; s.src.tph = v != null ? 'referencia comercial' : 'sin dato';
        });
        renderMaquinas();
      }
      if (k === 'financiacion' || k === 'seguroActivo') renderFormulario();
      renderResultados(); renderComparador();
    }
    if (t.id === 'eco-sens-m') { SENS.metrica = t.value; renderResultados(); }
    if (t.id === 'eco-sens-v') { SENS.variacion = parseFloat(t.value); renderResultados(); }
    if (t.id === 'eco-escenario') { ESCENARIO.nombre = t.value; renderResultados(); renderComparador(); }
    if (t.id === 'eco-sims' && t.value !== '') {
      const s = leerSims()[+t.value];
      if (s) aplicarEstado(s.estado);
    }
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'anadir' && SEL.length < MAX_M) { SEL.push(nuevaSeleccion(CAT.find(m => m.origen === 'competencia') ? CAT.find(m => m.origen === 'competencia').id : CAT[0].id)); renderTodo(); }
    if (act === 'quitar') { SEL.splice(+b.dataset.i, 1); renderTodo(); }
    if (act === 'anadir-ev') { const s = SEL[+b.dataset.i]; s.eventos.push({ anio: Math.min(3, Math.max(1, Math.round(SHARED.horizonte.v || 3))), tipo: 'reparacion', importe: 0, dias: 0 }); s.evAbierto = true; renderMaquinas(); renderResultados(); renderComparador(); }
    if (act === 'quitar-ev') { SEL[+b.dataset.i].eventos.splice(+b.dataset.j, 1); renderMaquinas(); renderResultados(); renderComparador(); }
    if (act === 'guardar') {
      const nombre = (window.prompt('Nombre de la simulación:', 'Simulación ' + (leerSims().length + 1)) || '').trim();
      if (!nombre) return;
      const sims = leerSims();
      sims.push({ nombre, fecha: new Date().toLocaleDateString('es-ES'), estado: estadoActual() });
      if (!escribirSims(sims)) alert('No se pudo guardar en este navegador (almacenamiento bloqueado).');
      actualizarListaSims();
    }
    if (act === 'duplicar') {
      const sims = leerSims();
      const idx = +($('#eco-sims').value);
      const base = Number.isInteger(idx) && sims[idx] ? sims[idx] : { nombre: 'Simulación', estado: estadoActual(), fecha: '' };
      const copia = { nombre: base.nombre + ' (copia)', fecha: new Date().toLocaleDateString('es-ES'), estado: base.estado };
      sims.push(copia);
      escribirSims(sims);
      aplicarEstado(copia.estado);
    }
    if (act === 'borrar') {
      const sims = leerSims();
      const idx = +($('#eco-sims').value);
      if (Number.isInteger(idx) && sims[idx] && confirm('¿Borrar la simulación "' + sims[idx].nombre + '"?')) {
        sims.splice(idx, 1); escribirSims(sims); actualizarListaSims();
      }
    }
  }

  function iniciar(competencia) {
    construirCatalogo(competencia);
    SEL = [nuevaSeleccion(porId('OL:OLNOVA 75 DK') ? 'OL:OLNOVA 75 DK' : (CAT[0] ? CAT[0].id : null))];
    renderFormulario();
    renderTodo();
    actualizarListaSims();
  }

  function cargarDatos() {
    Promise.all(BRB.map(b => getJ('data/tech/' + b.toLowerCase().replace(/ /g, '-') + '.json')).concat(BRB.map(b => getJ('data/tech-parciales/' + b.toLowerCase().replace(/ /g, '-') + '.json'))))
      .then(a => {
        const n = BRB.length;
        const comp = a.slice(0, n).flat().concat(a.slice(n).flat());
        iniciar(comp.filter(c => c && c.brand && c.model));
      });
  }

  // Interfaz que usan el informe PDF y la exportación a Excel (js/informe.js, js/excel.js)
  window.EcoAPI = {
    contexto: () => ({ SEL, SHARED, CAT, escenario: ESCENARIO.nombre, CAMPOS }),
    parametros, porId, resultadoDe, REF, ETQ_ESC,
    fmt: { eur, eur2, nf, porc, anios }
  };

  document.addEventListener('DOMContentLoaded', () => {
    const root = $('#eco');
    if (!root) return;
    root.addEventListener('change', onChange);
    root.addEventListener('input', e => { if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') onChange(e); });
    root.addEventListener('click', onClick);
    cargarDatos();
  });
})();
