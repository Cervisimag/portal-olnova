const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../js/motor.js');
const A = require('../js/asistente.js');

const base = {
  energia: 'diesel', precio: 480000, consumoLh: 40, consumoKwh: 0, tphEfectivo: 50, tphNominal: 50,
  precioCombustible: 1.35, costeHoraPersonal: 30, operarios: 1, horasDia: 10, diasAnio: 220,
  disponibilidad: 85, utilizacion: 80, tonAnuales: 30000, precioServicio: 12, ingresoMaterial: 0,
  mantModo: 'pct', mantPct: 6, envejecimientoMant: 0, financiacion: 'contado', residualPct: 10,
  vidaContable: 10, horizonte: 5, tasaDescuento: 8, impuesto: 25, inflacion: 0
};
const maq = (nombre, o, extra) => Object.assign({ nombre, estado: 'nueva', p: Object.assign({}, base, o) }, extra);
const ctx = (maquinas) => ({ escenario: 'Base', maquinas });
const A1 = maq('M-65', { precio: 390000, consumoLh: 30, tphEfectivo: 20, tonAnuales: 30000 });
const A2 = maq('M-75', { precio: 480000, consumoLh: 40, tphEfectivo: 50 });
const A3 = maq('M-85', { precio: 620000, consumoLh: 60, tphEfectivo: 100 });
const c3 = ctx([A1, A2, A3]);

const todo = r => [].concat(r.hechos, r.hipotesis, r.recomendaciones).join(' ');

test('lee números en formato español', () => {
  const n = A.numeros('procesar 30.000 toneladas y un 25 % más, 1,5 veces');
  assert.equal(n[0].v, 30000);
  assert.equal(n[1].v, 25); assert.equal(n[1].pct, true);
  assert.equal(n[2].v, 1.5);
});

test('toda respuesta separa hechos, hipótesis y recomendaciones', () => {
  for (const q of A.EJEMPLOS) {
    const r = A.responder(q, c3);
    assert.ok(Array.isArray(r.hechos) && Array.isArray(r.hipotesis) && Array.isArray(r.recomendaciones), q);
    assert.ok(r.titulo, q);
  }
});

test('rentabilidad con 30.000 t: marca la máquina que no alcanza la demanda y no la recomienda', () => {
  const r = A.responder('¿Qué máquina es más rentable para procesar 30.000 toneladas anuales?', c3);
  const t = todo(r);
  assert.match(t, /M-65: trata .*\(NO alcanza la demanda\)/);
  assert.match(t, /M-75: .*cubre la demanda/);
  const m = r.hechos.find(h => h.startsWith('Entre las que cubren'));
  assert.ok(m && !/M-65/.test(m));
});

test('el VAN que cita el asistente coincide con el motor', () => {
  const r = A.responder('¿Qué máquina es más rentable para procesar 30.000 toneladas anuales?', c3);
  const van = M.calcular(Object.assign({}, A2.p, { tonAnuales: 30000 })).indicadores.van;
  const esperado = Math.round(van).toLocaleString('es-ES');
  assert.ok(r.hechos.some(h => h.startsWith('M-75') && h.includes('VAN ' + esperado)));
});

test('800 horas al año: calcula con horas/día = 800/días y avisa de la pérdida de capacidad', () => {
  const r = A.responder('¿Qué ocurre si el cliente solo trabaja 800 horas al año?', c3);
  const q = M.calcular(Object.assign({}, A2.p, { horasDia: 800 / 220 }));
  assert.match(r.hechos.find(h => h.startsWith('M-75')), new RegExp(Math.round(q.horas.cap).toLocaleString('es-ES')));
  assert.match(todo(r), /NO alcanza la demanda|no alcanza/i);
});

test('menor coste por tonelada ordena por TCO y devuelve tabla', () => {
  const r = A.responder('¿Qué equipo tiene menor coste por tonelada?', c3);
  assert.ok(r.tabla && r.tabla.filas.length === 3);
  const tco = A.responder('x', c3) && ['M-65', 'M-75', 'M-85'].map(n => [n, M.calcular(c3.maquinas.find(m => m.nombre === n).p).indicadores.tcoTon]).sort((a, b) => a[1] - b[1]);
  assert.equal(r.tabla.filas[0][0], tco[0][0]);
});

test('combustible +25 %: el coste sube en diésel y no cambia en eléctricas', () => {
  const el = maq('E-1', { energia: 'electrico', consumoLh: 0, consumoKwh: 80, precioKwh: 0.15 });
  const r = A.responder('¿Qué sucede si aumenta un 25% el gasóleo?', ctx([A2, el]));
  const q0 = M.calcular(A2.p).indicadores.opexPorTonelada;
  const q1 = M.calcular(Object.assign({}, A2.p, { precioCombustible: 1.35 * 1.25 })).indicadores.opexPorTonelada;
  assert.ok(q1 > q0);
  const h = r.hechos.find(x => x.startsWith('M-75'));
  assert.match(h, new RegExp(q1.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace('.', '\\.')));
  if (el) assert.ok(r.hechos.some(x => x.startsWith('E-1') && /eléctrica/.test(x)));
});

test('combustible: indica si baja con «baja» y exige el porcentaje', () => {
  assert.match(A.responder('si baja un 10% el gasóleo', c3).titulo, /descenso/);
  assert.match(A.responder('¿y el gasóleo?', c3).recomendaciones.join(' '), /porcentaje/);
});

test('comprar o alquilar: sin cuota de renting no la inventa y da la cuota de equilibrio', () => {
  const r = A.responder('¿Es más rentable comprar o alquilar?', ctx([A2]));
  assert.match(r.hechos.join(' '), /No se ha indicado la cuota/);
  const eq = M.compararFinanciacion(A2.p).equilibrio.find(e => e.contra === 'contado').porVan;
  assert.match(r.hechos.join(' '), new RegExp('iguala el VAN de la compra al contado: ' + Math.round(eq).toLocaleString('es-ES').replace('.', '\\.')));
});

test('comprar o alquilar con cuota: cita los VAN del accionista del motor', () => {
  const m = maq('M-75', { rentaAnual: 90000 });
  const r = A.responder('¿Es más rentable comprar o alquilar?', ctx([m]));
  const c = M.compararFinanciacion(m.p);
  for (const f of c.filas.filter(x => x.ok)) assert.ok(r.hechos.some(h => h.includes('VAN del accionista ' + Math.round(f.van).toLocaleString('es-ES'))), f.tipo);
  assert.ok(r.hechos.some(h => /resulta mejor/.test(h)));
});

test('sustituir: sin máquina existente explica qué hace falta; con ella da la conclusión del motor', () => {
  assert.match(A.responder('¿Cuándo compensa sustituir la máquina actual?', c3).recomendaciones.join(' '), /Existente/);
  const vieja = maq('Vieja', { precio: 100000, consumoLh: 60, tphEfectivo: 60, tonAnuales: 80000 }, { estado: 'existente' });
  const nueva = maq('Nueva', { precio: 300000, consumoLh: 10, tphEfectivo: 60, tonAnuales: 80000 });
  const r = A.responder('¿Cuándo compensa sustituir la máquina actual?', ctx([vieja, nueva]));
  const s = M.sustitucion(vieja.p, nueva.p);
  assert.equal(s.mejorY, 0);
  assert.match(r.hechos[0], /Compensa sustituir ahora/);
});

test('ahorro acumulado de la más eficiente', () => {
  const r = A.responder('¿Qué ahorro acumulado supone una máquina más eficiente?', ctx([A2, A3]));
  assert.ok(r.tabla && r.tabla.filas.length === 1);
  const e2 = M.calcular(A2.p), e3 = M.calcular(A3.p);
  const mejor = e2.indicadores.opexPorTonelada <= e3.indicadores.opexPorTonelada ? 'M-75' : 'M-85';
  assert.match(r.hechos[0], new RegExp(mejor));
});

test('toneladas adicionales: si no hay precio de servicio no inventa nada', () => {
  const sin = ctx([maq('A', { precioServicio: 0 }), maq('B', { precioServicio: 0, precio: 700000 })]);
  const r = A.responder('¿Cuántas toneladas adicionales debe procesar la máquina más cara para justificar la inversión?', sin);
  assert.equal(r.hechos.length, 0);
  assert.match(r.recomendaciones.join(' '), /precio de venta del servicio/);
});

test('toneladas adicionales: el umbral calculado iguala el VAN de la referencia', () => {
  const barata = maq('Barata', { precio: 200000, tphEfectivo: 40, tonAnuales: 30000, consumoLh: 20 });
  const cara = maq('Cara', { precio: 700000, tphEfectivo: 120, tonAnuales: 30000, consumoLh: 50 });
  const r = A.responder('¿Cuántas toneladas adicionales debe procesar la máquina más cara para justificar la inversión?', ctx([barata, cara]));
  const vBar = M.calcular(barata.p).indicadores.van;
  const vCara = M.calcular(cara.p).indicadores.van;
  if (vCara >= vBar) { assert.match(r.hechos.join(' '), /No necesita toneladas adicionales/); return; }
  const t = M.umbral(cara.p, 'tonAnuales', { metrica: 'van', objetivo: vBar, lo: 30000, hi: M.calcular(cara.p).horas.cap });
  if (t == null) assert.match(r.hechos.join(' '), /Ni trabajando a plena capacidad/);
  else assert.match(r.hechos.join(' '), new RegExp(Math.round(t).toLocaleString('es-ES').replace('.', '\\.')));
});

test('datos incompletos: no calcula y lista lo que falta', () => {
  const r = A.responder('¿Qué equipo tiene menor coste por tonelada?', ctx([maq('Sin datos', { precio: 0 })]));
  assert.match(r.hechos[0], /No se puede calcular/);
  assert.ok(r.faltan.length > 0);
});

test('pregunta no reconocida: no inventa respuesta y ofrece ejemplos', () => {
  const r = A.responder('¿Qué tiempo hará mañana?', c3);
  assert.equal(r.ayuda, true);
  assert.match(r.recomendaciones[0], /Pruebe con/);
});

test('«rentable» no se confunde con «renting»', () => {
  const r = A.responder('¿Qué máquina es más rentable para 30.000 toneladas?', c3);
  assert.match(r.titulo, /Rentabilidad con/);
});

test('nunca recomienda automáticamente la de mayor producción o menor precio', () => {
  const r = A.responder('¿Qué máquina es más rentable para procesar 30.000 toneladas anuales?', c3);
  assert.match(r.recomendaciones.join(' '), /No decida solo por la máquina de mayor producción o menor precio/);
});

test('IVA no recuperable: cita inversión, OPEX y TCO calculados con el motor', () => {
  const r = A.responder('¿Qué pasa si el IVA no es recuperable?', c3);
  const x = A2;
  const sin = M.calcular({ ...x.p, ivaPct: 0 }), con = M.calcular({ ...x.p, ivaPct: 21, ivaRecuperablePct: 0 });
  const h = r.hechos.find(t => t.startsWith('M-75'));
  assert.ok(h.includes('inversión ' + Math.round(sin.inversion.total).toLocaleString('es-ES') + ' € → ' + Math.round(con.inversion.total).toLocaleString('es-ES') + ' €'));
  assert.ok(con.inversion.total > sin.inversion.total);
  assert.ok(r.tabla && r.tabla.filas.length === 3);
});

test('IVA recuperable: no hay coste adicional, solo caja a adelantar', () => {
  const r = A.responder('¿Y el IVA, si es recuperable al 100 %?', c3);
  assert.match(r.hechos.join(' '), /no hay coste adicional/);
});

test('IVA parcial: respeta el porcentaje indicado en la pregunta', () => {
  const r = A.responder('¿Qué pasa con el IVA si solo se recupera el 60 %?', c3);
  assert.match(r.titulo, /60,0 % recuperable/);
});
