/* Asistente comercial: interpreta preguntas frecuentes y las responde usando SOLO los cálculos del motor (js/motor.js).
   Es un motor de reglas, no un modelo de lenguaje: no inventa precios, producciones ni resultados.
   Cada respuesta separa hechos (calculados), hipótesis y recomendaciones.
   Uso en navegador: window.Asistente. Uso en Node: require('./js/asistente.js'). */
(function (root) {
  'use strict';
  const M = typeof module !== 'undefined' && module.exports ? require('./motor.js') : root.Motor;

  /* ---------- Formato ---------- */
  const nf = (v, d = 0) => (v == null || !isFinite(v) ? '—' : v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const eur = v => (v == null || !isFinite(v) ? '—' : nf(Math.round(v)) + ' €');
  const eur2 = v => (v == null || !isFinite(v) ? '—' : nf(v, 2) + ' €');
  const porc = v => (v == null || !isFinite(v) ? '—' : nf(v * 100, 1) + ' %');
  const anios = v => (v == null || !isFinite(v) ? 'no se recupera' : nf(v, 1) + ' años');
  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  /* ---------- Lectura de números en la pregunta (formato español: 30.000 · 1,5 · 25 %) ---------- */
  function numeros(q) {
    const out = [];
    const re = /(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?\s*(%|por\s*ciento)?/g;
    let m;
    while ((m = re.exec(q))) {
      out.push({ v: parseFloat(m[1].replace(/\./g, '') + (m[2] ? '.' + m[2] : '')), pct: !!m[3], fin: re.lastIndex });
    }
    return out;
  }
  const siguiente = (q, fin, n) => norm(q.slice(fin, fin + n));

  /* ---------- Utilidades de máquinas ---------- */
  const evalua = ctx => ctx.maquinas.map(x => Object.assign({}, x, { r: M.calcular(x.p) }));
  const buenas = ev => ev.filter(x => x.r.ok);
  const faltantes = ev => ev.filter(x => !x.r.ok).map(x => `${x.nombre}: ${x.r.errores.join('; ')}`);
  const conPrecio = ev => buenas(ev).some(x => x.p.precioServicio > 0);

  function hipBase(ctx, ev) {
    const p = (buenas(ev)[0] || ev[0] || {}).p || {};
    const h = [`Escenario: ${ctx.escenario}.`, `Horizonte de ${nf(p.horizonte)} años y tasa de descuento del ${nf(p.tasaDescuento, 1)} %.`];
    h.push(p.precioServicio > 0 ? `Precio de venta del servicio: ${eur2(p.precioServicio)}/t.` : 'No se ha indicado precio de venta del servicio: VAN, ROI y TIR no son representativos y solo se puede comparar el coste.');
    return h;
  }
  const recBase = [
    'Confirme con el cliente las toneladas, las horas reales y el material antes de dar la cifra por válida.',
    'No decida solo por la máquina de mayor producción o menor precio: pondere disponibilidad, servicio posventa, adecuación al material y riesgo.'
  ];
  const ordenar = (lista, f, asc) => lista.slice().sort((a, b) => (asc ? f(a) - f(b) : f(b) - f(a)));

  /* ---------- Respuestas ---------- */
  function rentableParaToneladas(ctx, ev, T) {
    const hip = hipBase(ctx, ev).concat([`Se evalúan todas las máquinas con ${nf(T)} t/año de demanda (el resto de datos sin cambios).`]);
    const rs = ev.map(x => Object.assign({}, x, { r: M.calcular(Object.assign({}, x.p, { tonAnuales: T })) }));
    const ok = buenas(rs);
    const hechos = [];
    if (!ok.length) return { titulo: `Rentabilidad con ${nf(T)} t/año`, hechos: ['No se puede calcular ninguna máquina.'], hipotesis: hip, recomendaciones: ['Complete los datos que faltan.'], faltan: faltantes(rs) };
    const conServicio = conPrecio(rs);
    ok.forEach(x => hechos.push(`${x.nombre}: trata ${nf(x.r.horas.trat)} t (${x.r.horas.insuficiente ? 'NO alcanza la demanda' : 'cubre la demanda'}), coste ${eur2(x.r.indicadores.opexPorTonelada)}/t, TCO ${eur2(x.r.indicadores.tcoTon)}/t${conServicio ? `, VAN ${eur(x.r.indicadores.van)}, payback ${anios(x.r.indicadores.payback)}` : ''}.`));
    const cubren = ok.filter(x => !x.r.horas.insuficiente);
    const rec = recBase.slice();
    if (!cubren.length) {
      hechos.push('Ninguna máquina cubre esa demanda con las horas actuales.');
      rec.unshift('Para cubrirla habría que ampliar horas o turnos, o valorar una máquina de mayor capacidad.');
    } else if (conServicio) {
      const m = ordenar(cubren, x => x.r.indicadores.van, false)[0];
      hechos.push(`Entre las que cubren la demanda, la de mayor VAN es ${m.nombre} (${eur(m.r.indicadores.van)}).`);
      const t = ordenar(cubren, x => x.r.indicadores.tcoTon, true)[0];
      if (t !== m) rec.unshift(`La de menor TCO por tonelada (${t.nombre}, ${eur2(t.r.indicadores.tcoTon)}/t) no coincide con la de mayor VAN: depende de si se prioriza el coste unitario o el retorno total.`);
    } else {
      const t = ordenar(cubren, x => x.r.indicadores.tcoTon, true)[0];
      hechos.push(`Sin precio de servicio solo se puede comparar el coste: el menor TCO por tonelada es ${t.nombre} (${eur2(t.r.indicadores.tcoTon)}/t).`);
    }
    return { titulo: `Rentabilidad con ${nf(T)} t/año`, hechos, hipotesis: hip, recomendaciones: rec, faltan: faltantes(rs) };
  }

  function pocasHoras(ctx, ev, H) {
    const hechos = [], hip = hipBase(ctx, ev);
    const rec = recBase.slice();
    const ok0 = buenas(ev);
    if (!ok0.length) return { titulo: `Con ${nf(H)} horas al año`, hechos: ['No se puede calcular ninguna máquina.'], hipotesis: hip, recomendaciones: ['Complete los datos que faltan.'], faltan: faltantes(ev) };
    hip.push(`Se mantienen los días de trabajo al año y se ajustan las horas diarias para sumar ${nf(H)} h programadas; disponibilidad y utilización no cambian.`);
    ok0.forEach(x => {
      const dias = x.p.diasAnio;
      const horasDia = H / dias;
      if (!(dias > 0) || horasDia > 24) { hechos.push(`${x.nombre}: ${nf(H)} h/año no son posibles con ${nf(dias)} días de trabajo.`); return; }
      const r2 = M.calcular(Object.assign({}, x.p, { horasDia }));
      if (!r2.ok) return;
      const a = x.r.indicadores, b = r2.indicadores;
      hechos.push(`${x.nombre}: pasa de ${nf(x.r.horas.hs)} h a ${nf(r2.horas.hs)} h programadas; capacidad ${nf(x.r.horas.cap)} → ${nf(r2.horas.cap)} t/año; trata ${nf(x.r.horas.trat)} → ${nf(r2.horas.trat)} t${r2.horas.insuficiente ? ' (NO alcanza la demanda)' : ''}; coste ${eur2(a.opexPorTonelada)} → ${eur2(b.opexPorTonelada)}/t${x.p.precioServicio > 0 ? `; VAN ${eur(a.van)} → ${eur(b.van)}` : ''}.`);
      if (r2.horas.insuficiente) rec.unshift(`${x.nombre} dejaría de cubrir la demanda: ${nf(r2.horas.hNec)} h/año necesarias frente a ${nf(r2.horas.hp)} h productivas.`);
    });
    return { titulo: `Con ${nf(H)} horas de trabajo al año`, hechos, hipotesis: hip, recomendaciones: rec, faltan: faltantes(ev) };
  }

  function menorCoste(ctx, ev) {
    const ok = buenas(ev);
    const hip = hipBase(ctx, ev);
    if (!ok.length) return { titulo: 'Menor coste por tonelada', hechos: ['No se puede calcular ninguna máquina.'], hipotesis: hip, recomendaciones: ['Complete los datos que faltan.'], faltan: faltantes(ev) };
    const filas = ordenar(ok, x => x.r.indicadores.tcoTon, true).map(x => [x.nombre, eur2(x.r.indicadores.opexPorTonelada) + '/t', eur2(x.r.indicadores.tcoTon) + '/t', x.r.horas.insuficiente ? 'No alcanza la demanda' : 'Cubre la demanda']);
    const mejorTco = ordenar(ok, x => x.r.indicadores.tcoTon, true)[0], mejorOpex = ordenar(ok, x => x.r.indicadores.opexPorTonelada, true)[0];
    const hechos = [`Menor TCO por tonelada: ${mejorTco.nombre} (${eur2(mejorTco.r.indicadores.tcoTon)}/t).`, `Menor coste operativo (OPEX) por tonelada: ${mejorOpex.nombre} (${eur2(mejorOpex.r.indicadores.opexPorTonelada)}/t).`];
    const rec = recBase.slice();
    if (mejorTco !== mejorOpex) rec.unshift('El orden por OPEX y por TCO difiere: el TCO incorpora inversión, amortización y gastos financieros.');
    const no = ok.filter(x => x.r.horas.insuficiente);
    if (no.length) rec.unshift(`No alcanzan la demanda: ${no.map(x => x.nombre).join(', ')}. Su coste por tonelada se refiere solo a lo que tratan.`);
    return { titulo: 'Menor coste por tonelada', hechos, hipotesis: hip, recomendaciones: rec, tabla: { cab: ['Equipo', 'OPEX por tonelada', 'TCO por tonelada', 'Capacidad'], filas }, faltan: faltantes(ev) };
  }

  function toneladasAdicionales(ctx, ev) {
    const ok = buenas(ev), hip = hipBase(ctx, ev);
    if (ok.length < 2) return { titulo: 'Toneladas adicionales para justificar la inversión', hechos: [], hipotesis: hip, recomendaciones: ['Añada al menos dos máquinas calculables al comparador.'], faltan: faltantes(ev) };
    if (!conPrecio(ev)) return { titulo: 'Toneladas adicionales para justificar la inversión', hechos: [], hipotesis: hip, recomendaciones: ['Indique el precio de venta del servicio: sin ingresos no se puede medir el retorno.'], faltan: [] };
    const cara = ordenar(ok, x => x.r.inversion.total, false)[0];
    const barata = ordenar(ok.filter(x => x !== cara), x => x.r.inversion.total, true)[0];
    const hechos = [`Máquina más cara: ${cara.nombre} (inversión ${eur(cara.r.inversion.total)}). Referencia: ${barata.nombre} (inversión ${eur(barata.r.inversion.total)}), con una demanda de ${nf(barata.p.tonAnuales)} t/año (trata ${nf(barata.r.horas.trat)} t).`];
    hip.push(`Las toneladas adicionales se venden al mismo precio de servicio (hipótesis: debe existir demanda comercial que lo justifique).`, `La máquina de referencia sigue tratando ${nf(barata.r.horas.trat)} t/año.`);
    const rec = recBase.slice();
    const vCara = cara.r.indicadores.van, vBar = barata.r.indicadores.van;
    if (vCara >= vBar) {
      hechos.push(`Con la demanda actual ya la supera: VAN ${eur(vCara)} frente a ${eur(vBar)}. No necesita toneladas adicionales.`);
    } else {
      const cap = cara.r.horas.cap;
      const t = M.umbral(cara.p, 'tonAnuales', { metrica: 'van', objetivo: vBar, lo: cara.p.tonAnuales, hi: cap });
      if (t == null) {
        const vMax = M.calcular(Object.assign({}, cara.p, { tonAnuales: cap })).indicadores.van;
        hechos.push(`Ni trabajando a plena capacidad (${nf(cap)} t/año, VAN ${eur(vMax)}) iguala el VAN de ${barata.nombre} (${eur(vBar)}).`);
        rec.unshift('La mayor inversión no se justifica solo con más volumen: revise precio de venta, costes o la oferta de la máquina.');
      } else {
        hechos.push(`${cara.nombre} iguala el VAN de ${barata.nombre} (${eur(vBar)}) con ${nf(t)} t/año: ${nf(t - cara.p.tonAnuales)} t más que las ${nf(cara.p.tonAnuales)} t actuales (${nf((t / cara.p.tonAnuales - 1) * 100, 1)} % más).`, `Su capacidad máxima es ${nf(cap)} t/año.`);
        rec.unshift('Compruebe que existe demanda real para ese volumen adicional antes de apoyarse en esta cifra.');
      }
    }
    return { titulo: 'Toneladas adicionales para justificar la inversión', hechos, hipotesis: hip, recomendaciones: rec, faltan: faltantes(ev) };
  }

  function subidaCombustible(ctx, ev, X) {
    const ok = buenas(ev), hip = hipBase(ctx, ev);
    hip.push(`El precio del combustible se modifica un ${nf(X, 1)} % en todas las máquinas diésel; las eléctricas no cambian.`);
    if (!ok.length) return { titulo: `Combustible ${X >= 0 ? '+' : ''}${nf(X, 1)} %`, hechos: ['No se puede calcular ninguna máquina.'], hipotesis: hip, recomendaciones: ['Complete los datos que faltan.'], faltan: faltantes(ev) };
    const hechos = [], rec = recBase.slice();
    const nuevo = ok.map(x => Object.assign({}, x, { r2: x.p.energia === 'electrico' ? x.r : M.calcular(Object.assign({}, x.p, { precioCombustible: x.p.precioCombustible * (1 + X / 100) })) }));
    const conServicio = conPrecio(ev);
    nuevo.forEach(x => {
      const a = x.r.indicadores, b = x.r2.indicadores;
      if (x.p.energia === 'electrico') { hechos.push(`${x.nombre}: eléctrica, no le afecta el precio del combustible.`); return; }
      hechos.push(`${x.nombre}: coste ${eur2(a.opexPorTonelada)} → ${eur2(b.opexPorTonelada)}/t (${b.opexPorTonelada >= a.opexPorTonelada ? '+' : ''}${eur2(b.opexPorTonelada - a.opexPorTonelada)}/t); OPEX anual ${eur(x.r.opex.total)} → ${eur(x.r2.opex.total)}${conServicio ? `; VAN ${eur(a.van)} → ${eur(b.van)}` : ''}.`);
    });
    if (ok.length > 1) {
      const antes = ordenar(ok, x => x.r.indicadores.tcoTon, true)[0];
      const despues = ordenar(nuevo, x => x.r2.indicadores.tcoTon, true)[0];
      hechos.push(antes.nombre === despues.nombre ? `El orden por TCO por tonelada no cambia: sigue siendo ${antes.nombre} la de menor coste.` : `El orden por TCO por tonelada cambia: pasa de ${antes.nombre} a ${despues.nombre} como la de menor coste.`);
    }
    return { titulo: `Efecto de un ${X >= 0 ? 'aumento' : 'descenso'} del ${nf(Math.abs(X), 1)} % del combustible`, hechos, hipotesis: hip, recomendaciones: rec, faltan: faltantes(ev) };
  }

  function comprarOAlquilar(ctx, ev) {
    const x = buenas(ev)[0], hip = hipBase(ctx, ev);
    if (!x) return { titulo: 'Comprar o alquilar', hechos: [], hipotesis: hip, recomendaciones: ['Complete los datos que faltan.'], faltan: faltantes(ev) };
    const c = M.compararFinanciacion(x.p);
    const ET = { contado: 'compra al contado', prestamo: 'compra con préstamo', leasing: 'leasing', renting: 'renting' };
    const ok = c.filas.filter(f => f.ok);
    const rec = recBase.slice();
    const hechos = ok.map(f => `${x.nombre}, ${ET[f.tipo]}: desembolso inicial ${eur(f.desembolsoInicial)}, TCO ${eur(f.tco)} (${eur2(f.tcoTon)}/t)${x.p.precioServicio > 0 ? `, VAN del accionista ${eur(f.van)}` : ''}.`);
    hip.push('Se comparan los flujos del accionista (entrada, cuotas, intereses e impuestos). En el renting la cuota es gasto operativo, sin valor residual ni inversión; el tratamiento contable real depende del contrato. En leasing no se valora la venta posterior de la máquina.');
    if (!c.tieneRenting) {
      hechos.push(`No se ha indicado la cuota anual de renting o alquiler de ${x.nombre}: no puedo compararla sin inventarla.`);
      rec.unshift('Introduzca la cuota anual en «Cuota anual de renting o alquiler operativo» para compararla con la compra.');
    }
    c.equilibrio.forEach(e => {
      if (e.porVan != null) hechos.push(`Cuota anual de renting que iguala el VAN de la ${ET[e.contra]}: ${eur(e.porVan)} (iguala el TCO: ${e.porTco == null ? '—' : eur(e.porTco)}).`);
    });
    if (c.tieneRenting && x.p.precioServicio > 0 && ok.length > 1) {
      const m = ok.slice().sort((a, b) => b.van - a.van)[0];
      hechos.push(`Por VAN del accionista resulta mejor: ${ET[m.tipo]} (${eur(m.van)}).`);
    }
    if (!ok.length) hechos.push('No se puede calcular ninguna opción.');
    rec.unshift('Compare también liquidez, riesgo de obsolescencia, mantenimiento incluido en el contrato y condiciones de fin de contrato.');
    const faltan = c.filas.filter(f => !f.ok && !f.sinCuota).map(f => `${ET[f.tipo]}: ${f.errores.join('; ')}`);
    return { titulo: 'Comprar o alquilar', hechos, hipotesis: hip, recomendaciones: rec, faltan };
  }

  function sustituir(ctx, ev) {
    const hip = hipBase(ctx, ev);
    const ia = ev.findIndex(x => x.estado === 'existente');
    const ib = ev.findIndex((x, i) => i !== ia && x.estado !== 'existente');
    if (ia < 0 || ib < 0) return { titulo: 'Cuándo compensa sustituir', hechos: [], hipotesis: hip, recomendaciones: ['Marque una máquina como «Existente» (con su valor de mercado actual) y añada otra «Nueva» o «Usada» con la que compararla.'], faltan: [] };
    const A = ev[ia], B = ev[ib];
    const s = M.sustitucion(A.p, B.p);
    if (!s.ok) return { titulo: 'Cuándo compensa sustituir', hechos: [], hipotesis: hip, recomendaciones: ['Faltan datos para comparar.'], faltan: [...new Set(s.errores)] };
    const hechos = [
      s.mejorY == null ? `No compensa sustituir ${A.nombre} por ${B.nombre} dentro del horizonte: mantener la actual da mejor VAN todos los años.` : (s.mejorY === 0 ? `Compensa sustituir ahora ${A.nombre} por ${B.nombre}.` : `El mejor momento para sustituir ${A.nombre} por ${B.nombre} es el año ${s.mejorY}.`),
      `VAN de mantener la actual: ${eur(s.vanKeep)}. VAN incremental de sustituir hoy: ${eur(s.incremental.van)}; TIR incremental ${s.incremental.tir == null ? 'sin solución' : porc(s.incremental.tir)}; payback incremental ${anios(s.incremental.payback)}.`
    ];
    hip.push('Análisis incremental: el precio de compra histórico de la máquina actual es un coste hundido; solo cuentan su valor de mercado y los flujos futuros. La sustituta se valora en precios del año de compra.');
    return { titulo: 'Cuándo compensa sustituir la máquina actual', hechos, hipotesis: hip, recomendaciones: recBase.slice(), faltan: faltantes(ev) };
  }

  function ahorro(ctx, ev) {
    const ok = buenas(ev), hip = hipBase(ctx, ev);
    if (ok.length < 2) return { titulo: 'Ahorro de la máquina más eficiente', hechos: [], hipotesis: hip, recomendaciones: ['Añada al menos dos máquinas calculables al comparador.'], faltan: faltantes(ev) };
    const mejor = ordenar(ok, x => x.r.indicadores.opexPorTonelada, true)[0];
    const hechos = [`La más eficiente por coste operativo es ${mejor.nombre} (${eur2(mejor.r.indicadores.opexPorTonelada)}/t).`];
    const filas = [];
    ok.filter(x => x !== mejor).forEach(x => {
      const n = Math.min(mejor.r.anios.length, x.r.anios.length);
      let ahorroOpex = 0;
      for (let i = 0; i < n; i++) ahorroOpex += x.r.anios[i].opex - mejor.r.anios[i].opex;
      const dTco = x.r.indicadores.tco - mejor.r.indicadores.tco;
      const dInv = mejor.r.inversion.total - x.r.inversion.total;
      hechos.push(`Frente a ${x.nombre}: ahorra ${eur(ahorroOpex)} de OPEX en ${n} años (${eur(x.r.anios[0].opex - mejor.r.anios[0].opex)} el primer año).`);
      filas.push([x.nombre, eur(ahorroOpex), eur(dInv), eur(dTco)]);
    });
    hip.push('El ahorro compara el OPEX acumulado con la misma demanda y sin descontar; no equivale al ahorro neto si la inversión es distinta.');
    const rec = recBase.slice();
    rec.unshift('Reste del ahorro de OPEX la diferencia de inversión: la columna «Diferencia de TCO» ya lo hace.');
    return { titulo: 'Ahorro acumulado de la máquina más eficiente', hechos, hipotesis: hip, recomendaciones: rec, tabla: { cab: ['Comparada con', 'Ahorro de OPEX acumulado', 'Más inversión de la eficiente', 'Diferencia de TCO (positivo = ahorro)'], filas }, faltan: faltantes(ev) };
  }

  function efectoIVA(ctx, ev, rec) {
    const ok = buenas(ev), hip = hipBase(ctx, ev);
    const ivaP = (ok[0] && ok[0].p.ivaPct > 0) ? ok[0].p.ivaPct : 21;
    hip.push(`IVA del ${nf(ivaP, 1)} % con un ${nf(rec, 1)} % recuperable. Los importes de entrada son sin IVA; mano de obra, seguros y personal fijo se consideran exentos. El IVA repercutido de las ventas se traslada al cliente.`);
    if (!ok.length) return { titulo: 'Efecto del IVA', hechos: ['No se puede calcular ninguna máquina.'], hipotesis: hip, recomendaciones: ['Complete los datos que faltan.'], faltan: faltantes(ev) };
    const hechos = [], filas = [];
    const conServicio = conPrecio(ev);
    ok.forEach(x => {
      const sin = M.calcular(Object.assign({}, x.p, { ivaPct: 0 }));
      const con = M.calcular(Object.assign({}, x.p, { ivaPct: ivaP, ivaRecuperablePct: rec }));
      if (!sin.ok || !con.ok) return;
      const a = sin.indicadores, b = con.indicadores;
      hechos.push(`${x.nombre}: inversión ${eur(sin.inversion.total)} → ${eur(con.inversion.total)}; OPEX año 1 ${eur(sin.opex.total)} → ${eur(con.opex.total)}; TCO ${eur2(a.tcoTon)} → ${eur2(b.tcoTon)}/t${conServicio ? `; VAN ${eur(a.van)} → ${eur(b.van)}` : ''}${con.iva.necesidadCaja > 0 ? `; caja de IVA a adelantar ${eur(con.iva.necesidadCaja)}` : ''}.`);
      filas.push([x.nombre, eur(con.iva.inversionNoRecuperable), eur(con.iva.opexNoRecuperableAnio1), eur(con.iva.necesidadCaja)]);
    });
    if (rec >= 100) hechos.push('Con el IVA totalmente recuperable no hay coste adicional: solo hay que adelantar caja hasta la devolución.');
    else if (ok.length > 1) {
      const r0 = ok.map(x => [x, M.calcular(Object.assign({}, x.p, { ivaPct: 0 }))]).sort((a, b) => a[1].indicadores.tcoTon - b[1].indicadores.tcoTon)[0][0];
      const r1 = ok.map(x => [x, M.calcular(Object.assign({}, x.p, { ivaPct: ivaP, ivaRecuperablePct: rec }))]).sort((a, b) => a[1].indicadores.tcoTon - b[1].indicadores.tcoTon)[0][0];
      hechos.push(r0 === r1 ? `El IVA no cambia cuál tiene menor TCO por tonelada: sigue siendo ${r0.nombre}.` : `El IVA cambia cuál tiene menor TCO por tonelada: pasa de ${r0.nombre} a ${r1.nombre}.`);
    }
    const rec2 = recBase.slice();
    rec2.unshift('Confirme con el departamento fiscal del cliente qué porcentaje del IVA es realmente deducible (prorrata) antes de dar la cifra por válida.');
    return { titulo: rec >= 100 ? 'IVA recuperable' : `IVA con un ${nf(rec, 1)} % recuperable`, hechos, hipotesis: hip, recomendaciones: rec2,
      tabla: { cab: ['Equipo', 'IVA no recuperable en la inversión', 'IVA no recuperable en el OPEX (año 1)', 'IVA a adelantar (caja)'], filas }, faltan: faltantes(ev) };
  }

  function resumen(ctx, ev) {
    const hip = hipBase(ctx, ev);
    const hechos = [];
    buenas(ev).forEach(x => {
      const I = x.r.indicadores;
      hechos.push(`${x.nombre}: trata ${nf(x.r.horas.trat)} t/año en ${nf(x.r.horas.hUso)} h; OPEX ${eur(x.r.opex.total)} (${eur2(I.opexPorTonelada)}/t), TCO ${eur2(I.tcoTon)}/t${x.p.precioServicio > 0 ? `, EBITDA ${eur(I.ebitdaAnio1)}, VAN ${eur(I.van)}, payback ${anios(I.payback)}` : ''}.`);
      x.r.avisos.forEach(a => hechos.push(`Aviso (${x.nombre}): ${a}`));
    });
    if (!hechos.length) hechos.push('No hay ninguna máquina calculable todavía.');
    return { titulo: 'Resumen de resultados', hechos, hipotesis: hip, recomendaciones: recBase.slice(), faltan: faltantes(ev) };
  }

  const EJEMPLOS = [
    '¿Qué máquina es más rentable para procesar 30.000 toneladas anuales?',
    '¿Qué ocurre si el cliente solo trabaja 800 horas al año?',
    '¿Qué equipo tiene menor coste por tonelada?',
    '¿Cuántas toneladas adicionales debe procesar la máquina más cara para justificar la inversión?',
    '¿Qué sucede si aumenta un 25% el gasóleo?',
    '¿Es más rentable comprar o alquilar?',
    '¿Cuándo compensa sustituir la máquina actual?',
    '¿Qué ahorro acumulado supone una máquina más eficiente?',
    '¿Qué pasa si el IVA no es recuperable?'
  ];

  function ayuda(ctx, ev) {
    return { titulo: 'No he entendido la pregunta', hechos: ['Solo respondo con los datos y cálculos de este análisis; no invento resultados.'], hipotesis: [], recomendaciones: ['Pruebe con una de estas preguntas: ' + EJEMPLOS.join(' · ')], faltan: [], ayuda: true };
  }

  /* ---------- Entrada principal ---------- */
  function responder(pregunta, ctx) {
    const q = String(pregunta || '').trim();
    const n = norm(q);
    const ev = evalua(ctx);
    const nums = numeros(q);
    let r;
    if (/\biva\b/.test(n)) {
      const noRec = /no (es |sea |se )?(puede )?(recuper|deduc)|sin recuper|irrecuper|no deduc/.test(n);
      const pc = nums.find(x => x.pct);
      r = efectoIVA(ctx, ev, pc ? Math.min(100, pc.v) : (noRec ? 0 : 100));
    } else if (/(comprar|compra|adquirir).*(alquil|renting)|(alquil|renting).*(comprar|compra)|\brenting\b|alquil/.test(n)) r = comprarOAlquilar(ctx, ev);
    else if (/sustitu|reemplaz|renov|cambiar (la )?maquina/.test(n)) r = sustituir(ctx, ev);
    else if (/ahorro/.test(n)) r = ahorro(ctx, ev);
    else if (/gasoleo|gasolina|combustible|diesel|carburante/.test(n)) {
      const p = nums.find(x => x.pct) || nums.find(x => x.v <= 300);
      if (!p) r = { titulo: 'Combustible', hechos: [], hipotesis: [], recomendaciones: ['Indique el porcentaje de variación, por ejemplo: «¿Qué sucede si aumenta un 25% el gasóleo?»'], faltan: [] };
      else r = subidaCombustible(ctx, ev, /baj|disminu|reduc|descen|abarat/.test(n) ? -p.v : p.v);
    } else if (/adicional|justific/.test(n)) r = toneladasAdicionales(ctx, ev);
    else if (/hora/.test(n) && nums.length) {
      const h = nums.find(x => /hora/.test(siguiente(q, x.fin, 12))) || nums[0];
      r = pocasHoras(ctx, ev, h.v);
    } else if (/menor coste|coste por tonelada|mas barat|menor tco|mas economic|menos cuesta/.test(n)) r = menorCoste(ctx, ev);
    else if (/rentable|que maquina|mas conviene|mejor maquina/.test(n)) {
      const t = nums.find(x => !x.pct && /^(t\b|ton)/.test(siguiente(q, x.fin, 12).trim())) || nums.find(x => !x.pct && x.v >= 100);
      if (!t) r = { titulo: 'Rentabilidad', hechos: [], hipotesis: [], recomendaciones: ['Indique el volumen anual, por ejemplo: «¿Qué máquina es más rentable para procesar 30.000 toneladas anuales?»'], faltan: [] };
      else r = rentableParaToneladas(ctx, ev, t.v);
    } else if (/resumen|resultado|explica|como va|que sale/.test(n)) r = resumen(ctx, ev);
    else r = ayuda(ctx, ev);
    r.pregunta = q;
    return r;
  }

  const API = { responder, numeros, EJEMPLOS };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.Asistente = API;

  /* ---------- Interfaz (solo navegador) ---------- */
  if (typeof document !== 'undefined') {
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const lista = xs => (xs && xs.length ? `<ul>${xs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="eco-nota">—</p>');

    const contexto = () => {
      const c = EcoAPI.contexto();
      return {
        escenario: EcoAPI.ETQ_ESC[c.escenario],
        maquinas: c.SEL.map(s => {
          const m = EcoAPI.porId(s.id) || {};
          const nombre = (m.modelo || '').toUpperCase().startsWith((m.marca || '').toUpperCase()) ? m.modelo : (m.marca || '') + ' ' + (m.modelo || '');
          return { nombre, estado: s.estado, p: Motor.aplicarEscenario(EcoAPI.parametros(s), c.escenario) };
        })
      };
    };

    const render = r => {
      const tabla = r.tabla ? `<div class="eco-tabla"><table><thead><tr>${r.tabla.cab.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.tabla.filas.map(f => `<tr>${f.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
      const faltan = r.faltan && r.faltan.length ? `<div class="eco-aviso eco-err"><strong>Faltan datos en:</strong>${lista(r.faltan)}</div>` : '';
      return `<div class="eco-resp"><p class="eco-preg">${esc(r.pregunta)}</p><h4>${esc(r.titulo)}</h4>
        ${r.ayuda ? '' : '<h5>Hechos (calculados)</h5>'}${lista(r.hechos)}${tabla}
        ${r.hipotesis && r.hipotesis.length ? `<h5>Hipótesis</h5>${lista(r.hipotesis)}` : ''}
        ${r.recomendaciones && r.recomendaciones.length ? `<h5>${r.ayuda ? 'Ejemplos' : 'Recomendaciones'}</h5>${lista(r.recomendaciones)}` : ''}${faltan}</div>`;
    };

    const preguntar = q => {
      if (!q || !q.trim() || typeof EcoAPI === 'undefined') return;
      const salida = document.getElementById('eco-asistente');
      salida.insertAdjacentHTML('afterbegin', render(responder(q, contexto())));
    };

    document.addEventListener('DOMContentLoaded', () => {
      const cajas = document.getElementById('asist-chips');
      if (cajas) cajas.innerHTML = EJEMPLOS.map(e => `<button class="del" data-ask="${esc(e)}">${esc(e)}</button>`).join('');
      document.addEventListener('click', e => {
        const b = e.target.closest('[data-ask],[data-asist]');
        if (!b) return;
        if (b.dataset.ask) { preguntar(b.dataset.ask); return; }
        if (b.dataset.asist === 'enviar') { const i = document.getElementById('asist-q'); preguntar(i.value); i.value = ''; }
        if (b.dataset.asist === 'limpiar') document.getElementById('eco-asistente').innerHTML = '';
      });
      const i = document.getElementById('asist-q');
      if (i) i.addEventListener('keydown', e => { if (e.key === 'Enter') { preguntar(i.value); i.value = ''; } });
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
