// Pruebas del motor económico. Ejecutar: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../js/motor.js');

const base = {
  precio: 245000, descuentoPct: 0, transporte: 0, puestaEnMarcha: 0, formacion: 0, opcionales: 0,
  financiacion: 'contado', energia: 'diesel',
  tonAnuales: 30000, horasDia: 10, diasAnio: 220, disponibilidad: 85, utilizacion: 80,
  tphNominal: 100, tphEfectivo: 80,
  consumoLh: 20, precioCombustible: 1.35, adblueEurH: 0, desgasteEurH: 0, lubFiltrosEurH: 0,
  manipulacionEurH: 0, otrosConsumiblesEurH: 0, operarios: 1, costeHoraPersonal: 30,
  mantModo: 'pct', mantPct: 6, mantEurH: 0, mantContratoAnual: 0,
  seguroActivo: false, seguroPct: 0, administracionAnual: 0, alquilerAnual: 0,
  personalFijoAnual: 0, disponibilidadAnual: 0, otrosFijosAnual: 0,
  precioServicio: 12, ingresoMaterial: 0, horizonte: 5, inflacion: 0, envejecimientoMant: 0,
  impuesto: 0, tasaDescuento: 8, residualPct: 0, vidaUtil: 10, capitalCirculante: 0,
  tin: 6, plazo: 5, carencia: 0, comisionPct: 0, entradaPct: 0, opcionCompraPct: 10, rentaAnual: 0
};

test('cadena de horas: programadas > disponibles > productivas', () => {
  const h = M.horas(base);
  assert.equal(h.hs, 2200);                 // 10 h × 220 días
  assert.equal(h.ha, 1870);                 // × 85 %
  assert.equal(h.hp, 1496);                 // × 80 %
  assert.equal(h.cap, 1496 * 80);           // capacidad anual
  assert.equal(h.trat, 30000);              // mínimo(capacidad, demanda)
  assert.equal(h.hUso, 30000 / 80);         // horas operadas = demanda / t/h
  assert.equal(h.sobrada, true);            // la máquina no se ocupa entera
  assert.equal(h.insuficiente, false);
});

test('demanda mayor que capacidad: se trata solo la capacidad', () => {
  const h = M.horas({ ...base, tonAnuales: 500000 });
  assert.equal(h.insuficiente, true);
  assert.equal(h.trat, 1496 * 80);
  assert.equal(h.hUso, h.hp);
});

test('producción nula o demanda cero no provocan división por cero', () => {
  const h = M.horas({ ...base, tphEfectivo: 0 });
  assert.equal(h.hNec, null);
  assert.equal(h.hUso, 0);
  assert.equal(h.trat, 0);
  const r = M.calcular({ ...base, tphEfectivo: 0 });
  assert.equal(r.ok, false);
  assert.ok(r.errores.some(e => e.includes('producción efectiva')));
});

test('combustible y mano de obra sobre horas operadas; mantenimiento por %', () => {
  const r = M.calcular(base);
  assert.equal(r.ok, true);
  const h = r.horas.hUso;
  const fuel = r.opex.lineas.find(l => l.concepto === 'Combustible').importe;
  assert.ok(Math.abs(fuel - 20 * 1.35 * h) < 1e-6);
  const labour = r.opex.lineas.find(l => l.concepto === 'Mano de obra operativa').importe;
  assert.ok(Math.abs(labour - 30 * h) < 1e-6);
  const mant = r.opex.lineas.find(l => l.concepto.startsWith('Mantenimiento')).importe;
  assert.ok(Math.abs(mant - 0.06 * 245000) < 1e-6);
});

test('mantenimiento: un solo modo, sin duplicar', () => {
  const porHora = M.calcular({ ...base, mantModo: 'horas', mantEurH: 10 });
  const lineas = porHora.opex.lineas.filter(l => l.concepto.startsWith('Mantenimiento'));
  assert.equal(lineas.length, 1);
  assert.ok(Math.abs(lineas[0].importe - 10 * porHora.horas.hUso) < 1e-6);
});

test('préstamo: capital amortizado = capital prestado y saldo final = 0', () => {
  const inv = M.inversion(base);
  const fin = M.plan({ ...base, financiacion: 'prestamo', entradaPct: 20, tin: 5, plazo: 5, carencia: 1 }, inv);
  assert.ok(Math.abs(fin.principal - inv.total * 0.8) < 1e-6);
  const amort = fin.filas.reduce((s, f) => s + f.amortizacion, 0);
  assert.ok(Math.abs(amort - fin.principal) < 1e-6);
  assert.equal(fin.filas[fin.filas.length - 1].saldoFin, 0);
  // año de carencia: solo intereses
  assert.equal(fin.filas[0].amortizacion, 0);
  assert.ok(Math.abs(fin.filas[0].interes - fin.principal * 0.05) < 1e-6);
});

test('préstamo sin carencia: cuota constante (anualidad)', () => {
  const f = M.cuadro(100000, 0.06, 4, 0, 0);
  const c = f.map(x => x.cuota);
  for (const x of c) assert.ok(Math.abs(x - c[0]) < 1e-6);
  assert.ok(Math.abs(f[3].saldoFin) < 1e-6);
});

test('valor residual (balón) se paga en el último año y el saldo queda a cero', () => {
  const f = M.cuadro(100000, 0.05, 5, 0, 20000);
  assert.ok(Math.abs(f[4].saldoFin) < 1e-6);
  const amort = f.reduce((s, x) => s + x.amortizacion, 0);
  assert.ok(Math.abs(amort - 100000) < 1e-4);
});

test('tipo de interés 0 %: funciona sin dividir por cero', () => {
  const f = M.cuadro(50000, 0, 5, 0, 0);
  assert.ok(f.every(x => x.interes === 0));
  assert.ok(Math.abs(f.reduce((s, x) => s + x.amortizacion, 0) - 50000) < 1e-6);
});

test('VAN de flujos conocidos', () => {
  // -100 hoy, 60 y 60 a uno y dos años, al 10 %
  const v = M.vpn([-100, 60, 60], 0.10);
  assert.ok(Math.abs(v - (-100 + 60 / 1.1 + 60 / 1.21)) < 1e-9);
});

test('TIR de flujos conocidos y ausencia de solución', () => {
  const t = M.tir([-100, 60, 60]);
  assert.ok(Math.abs(t.valor - 0.1306623863) < 1e-6);
  assert.equal(M.tir([-100, -10, -10]).valor, null);     // todo negativo
  assert.equal(M.tir([100, 10, 10]).valor, null);        // todo positivo
});

test('payback simple con interpolación', () => {
  assert.ok(Math.abs(M.payback([-100, 40, 40, 40], 0) - (2 + 20 / 40)) < 1e-9);
  assert.equal(M.payback([-100, 10, 10], 0), null);      // no se recupera
  assert.equal(M.payback([0, 10, 10], 0), null);         // sin inversión
});

test('payback descontado es mayor que el simple con tasa positiva', () => {
  const f = [-100, 50, 50, 50, 50];
  const s = M.payback(f, 0), d = M.payback(f, 0.1);
  assert.ok(d > s);
});

test('coste por tonelada = OPEX / toneladas tratadas', () => {
  const r = M.calcular(base);
  const expected = r.opex.total / r.horas.trat;
  assert.ok(Math.abs(r.indicadores.opexPorTonelada - expected) < 1e-9);
});

test('EBITDA = ingresos − OPEX, sin amortización ni intereses', () => {
  const r = M.calcular({ ...base, financiacion: 'prestamo', entradaPct: 0, tin: 10, plazo: 5 });
  const a = r.anios[0];
  assert.ok(Math.abs(a.ebitda - (a.ingresos - a.opex)) < 1e-6);
  assert.ok(a.intereses > 0);
  assert.ok(Math.abs(a.ebit - (a.ebitda - a.dep)) < 1e-6);
});

test('renting: sin inversión en el proyecto y cuota como gasto operativo', () => {
  const r = M.calcular({ ...base, financiacion: 'renting', rentaAnual: 50000 });
  assert.equal(r.financiacion.propiedad, false);
  assert.equal(r.indicadores.roi, null);
  assert.equal(r.indicadores.payback, null);
  assert.ok(r.anios.every(a => a.opex >= 50000));
});

test('escenarios: el caso base no cambia nada y el conservador reduce producción', () => {
  const b = M.aplicarEscenario(base, 'base');
  assert.equal(b.tphEfectivo, base.tphEfectivo);
  const c = M.aplicarEscenario(base, 'conservador');
  assert.ok(c.tphEfectivo < base.tphEfectivo);
  assert.ok(c.precioCombustible > base.precioCombustible);
});

test('sin cantidad de horas válida se bloquea el cálculo', () => {
  const r = M.calcular({ ...base, horasDia: 0 });
  assert.equal(r.ok, false);
});

test('consistencia: flujo acumulado final = suma de flujos del proyecto', () => {
  const r = M.calcular(base);
  const suma = r.flujos.proyecto.reduce((s, x) => s + x, 0);
  const ultimo = r.indicadores.flujoAcumulado[r.indicadores.flujoAcumulado.length - 1];
  assert.ok(Math.abs(suma - ultimo) < 1e-6);
});

test('tornado: ordenado por efecto y con el signo esperado', () => {
  const p = { ...base, precioServicio: 12 };
  const s = M.sensibilidad(p, { variacion: 0.1, metrica: 'van' });
  assert.equal(s.ok, true);
  for (let i = 1; i < s.filas.length; i++) assert.ok(s.filas[i - 1].swing >= s.filas[i].swing);
  const ps = s.filas.find(f => f.k === 'precioServicio');
  assert.ok(ps.alto > ps.bajo);                      // más precio de venta, más VAN
  const pc = s.filas.find(f => f.k === 'precioCombustible');
  assert.ok(pc.alto < pc.bajo);                      // más combustible, menos VAN
  assert.ok(!s.filas.some(f => f.k === 'tin'));      // al contado el interés no influye
});

test('tornado: sin datos suficientes no calcula', () => {
  const s = M.sensibilidad({ ...base, precio: 0 });
  assert.equal(s.ok, false);
});

test('umbral de toneladas: el VAN en el umbral es cero', () => {
  const p = { ...base, precioServicio: 12 };
  const t = M.umbral(p, 'tonAnuales', { lo: 1, hi: M.horas(p).cap });
  assert.ok(t > 0 && t < M.horas(p).cap);
  const van = M.calcular({ ...p, tonAnuales: t }).indicadores.van;
  assert.ok(Math.abs(van) < 1);
});

test('umbral máximo del combustible: el VAN en el umbral es cero', () => {
  const p = { ...base, precioServicio: 12 };
  const c = M.umbral(p, 'precioCombustible', { lo: 0.01, hi: 60 });
  assert.ok(c > p.precioCombustible);
  const van = M.calcular({ ...p, precioCombustible: c }).indicadores.van;
  assert.ok(Math.abs(van) < 1);
});

test('umbral sin cambio de signo devuelve null', () => {
  const p = { ...base, precioServicio: 12 };
  assert.equal(M.umbral(p, 'precioServicio', { lo: 50, hi: 100 }), null);   // VAN siempre positivo en ese rango
});

test('curva: monótona en toneladas cuando el servicio cubre el coste variable', () => {
  const p = { ...base, precioServicio: 12 };
  const c = M.curva(p, 'tonAnuales', { puntos: 5, rango: [0.2, 0.9] });
  for (let i = 1; i < c.length; i++) assert.ok(c[i].y >= c[i - 1].y);
});

/* ---------- Ciclo de vida ---------- */
test('evento extraordinario: aumenta el OPEX solo en su año y baja el EBITDA en la misma cantidad', () => {
  const sin = M.calcular({ ...base, precioServicio: 12 });
  const con = M.calcular({ ...base, precioServicio: 12, eventos: [{ anio: 3, tipo: 'sustitucion', importe: 40000 }] });
  for (let i = 0; i < 5; i++) {
    const d = con.anios[i].opex - sin.anios[i].opex;
    assert.ok(Math.abs(d - (i === 2 ? 40000 : 0)) < 1e-6);
  }
  assert.ok(Math.abs((sin.anios[2].ebitda - con.anios[2].ebitda) - 40000) < 1e-6);
});

test('evento fuera del horizonte se ignora', () => {
  const a = M.calcular({ ...base, precioServicio: 12 });
  const b = M.calcular({ ...base, precioServicio: 12, eventos: [{ anio: 9, importe: 99999 }] });
  assert.equal(a.indicadores.van, b.indicadores.van);
});

test('parada programada: reduce la capacidad y las toneladas solo ese año', () => {
  const p = { ...base, precioServicio: 12, tonAnuales: 110000 };
  const r = M.calcular({ ...p, eventos: [{ anio: 2, tipo: 'parada', dias: 40, importe: 0 }] });
  assert.equal(r.anios[0].trat, 110000);
  assert.ok(r.anios[1].trat < 110000);
  assert.equal(r.anios[2].trat, 110000);
  assert.ok(r.anios[1].ingresos < r.anios[0].ingresos);
});

test('variación propia del combustible sustituye a la inflación solo en la energía', () => {
  const p = { ...base, precioServicio: 12, inflacion: 0 };
  const a = M.calcular(p);
  const b = M.calcular({ ...p, variacionEnergia: 10 });
  const energia1 = a.opex.lineas.find(l => l.concepto === 'Combustible').importe;
  assert.ok(Math.abs((b.anios[2].opex - a.anios[2].opex) - energia1 * (1.1 * 1.1 - 1)) < 1e-6);
  assert.equal(b.anios[0].opex, a.anios[0].opex);
});

test('valor de mercado: el residual sigue la curva anual y la amortización contable es coherente', () => {
  const r = M.calcular({ ...base, precioServicio: 12, depMercadoPct: 10, horizonte: 5 });
  const C = r.inversion.total;
  assert.ok(Math.abs(r.financiacion.resid - C * Math.pow(0.9, 5)) < 1e-6);
  assert.ok(Math.abs(r.financiacion.venta - C * Math.pow(0.9, 5)) < 1e-6);
  assert.ok(Math.abs(r.anios[0].dep - (C - r.financiacion.resid) / 10) < 1e-6);
});

test('sustitución: una máquina idéntica no aporta ventaja al sustituir hoy', () => {
  const pA = { ...base, precioServicio: 12, tonAnuales: 100000 };
  const s = M.sustitucion(pA, { ...pA });
  assert.equal(s.ok, true);
  assert.ok(Math.abs(s.filas[0].delta) < 1e-6);
  assert.equal(s.mejorY, null);
});

test('sustitución: una máquina mucho más eficiente compensa y se recomienda sustituir pronto', () => {
  const pA = { ...base, precioServicio: 12, tonAnuales: 100000, precio: 100000, consumoLh: 60 };
  const pB = { ...pA, precio: 300000, consumoLh: 10 };
  const s = M.sustitucion(pA, pB);
  assert.ok(s.filas[0].delta > 0);
  assert.equal(s.mejorY, 0);
  assert.ok(s.ahorroAcumulado[s.ahorroAcumulado.length - 1] > 0);
  assert.ok(s.incremental.van > 0);
});

test('sustitución: una máquina peor nunca compensa (se mantiene la actual)', () => {
  const pA = { ...base, precioServicio: 12, tonAnuales: 100000, precio: 100000, consumoLh: 30 };
  const pB = { ...pA, precio: 400000, consumoLh: 80 };
  const s = M.sustitucion(pA, pB);
  assert.equal(s.mejorY, null);
  assert.ok(s.filas.every(f => f.delta < 0));
});

test('sustitución: sin datos obligatorios devuelve error y no calcula', () => {
  const s = M.sustitucion({ ...base, precio: 0 }, base);
  assert.equal(s.ok, false);
});

/* ---------- Comprar frente a alquilar ---------- */
test('compararFinanciacion: contado = VAN del proyecto; préstamo y leasing difieren del contado', () => {
  const p = { ...base, precioServicio: 12, rentaAnual: 60000, impuesto: 25, residualPct: 10 };
  const c = M.compararFinanciacion(p);
  const por = t => c.filas.find(f => f.tipo === t);
  assert.ok(c.filas.every(f => f.ok));
  assert.ok(Math.abs(por('contado').van - M.calcular({ ...p, financiacion: 'contado' }).indicadores.van) < 1e-6);
  assert.notEqual(Math.round(por('prestamo').van), Math.round(por('contado').van));
  assert.ok(por('prestamo').costeFinanciero > 0 && por('contado').costeFinanciero === 0);
  assert.ok(por('contado').desembolsoInicial > por('prestamo').desembolsoInicial);
  assert.equal(por('renting').desembolsoInicial, 0);
});

test('compararFinanciacion: conciliación del flujo del accionista (pagos totales y acumulado)', () => {
  const p = { ...base, precioServicio: 12, rentaAnual: 60000, impuesto: 0, residualPct: 0, horizonte: 5 };
  const f = M.compararFinanciacion(p).filas.find(x => x.tipo === 'prestamo');
  const r = f.r;
  const sumaEbitda = r.anios.reduce((s, a) => s + a.ebitda, 0);
  // con impuesto 0 y sin residual: acumulado final = EBITDA total − entrada − cuotas − comisiones
  const cuotas = r.anios.reduce((s, a) => s + a.cuota, 0);
  assert.ok(Math.abs(f.acumuladoFinal - (sumaEbitda - r.financiacion.entrada - cuotas - r.financiacion.comisiones)) < 1e-4);
});

test('compararFinanciacion: sin cuota de renting no inventa una y calcula el equilibrio', () => {
  const p = { ...base, precioServicio: 12, rentaAnual: 0 };
  const c = M.compararFinanciacion(p);
  const R = c.filas.find(f => f.tipo === 'renting');
  assert.equal(R.ok, false); assert.equal(R.sinCuota, true);
  assert.equal(c.tieneRenting, false);
  assert.ok(c.equilibrio.length >= 1);
});

test('cuota de equilibrio: con esa cuota el renting iguala el VAN (y el TCO) de la compra', () => {
  const p = { ...base, precioServicio: 12, rentaAnual: 0 };
  const c = M.compararFinanciacion(p);
  const eq = c.equilibrio.find(e => e.contra === 'contado');
  assert.ok(eq.porVan > 0 && eq.porTco > 0);
  const compra = c.filas.find(f => f.tipo === 'contado');
  const ren = M.calcular({ ...p, financiacion: 'renting', rentaAnual: eq.porVan });
  assert.ok(Math.abs(ren.indicadores.vanAccionista - compra.van) < 1);
  const ren2 = M.calcular({ ...p, financiacion: 'renting', rentaAnual: eq.porTco });
  assert.ok(Math.abs(ren2.indicadores.tco - compra.tco) < 1);
});

test('renting más barato que el equilibrio gana por VAN; más caro pierde', () => {
  const p = { ...base, precioServicio: 12, rentaAnual: 0 };
  const eq = M.compararFinanciacion(p).equilibrio.find(e => e.contra === 'contado').porVan;
  const van = (renta) => M.compararFinanciacion({ ...p, rentaAnual: renta, financiacion: 'contado' }).filas;
  const g = f => ({ c: f.find(x => x.tipo === 'contado').van, r: f.find(x => x.tipo === 'renting').van });
  assert.ok(g(van(eq * 0.8)).r > g(van(eq * 0.8)).c);
  assert.ok(g(van(eq * 1.2)).r < g(van(eq * 1.2)).c);
});

test('compararFinanciacion: datos obligatorios ausentes devuelven error por opción', () => {
  const c = M.compararFinanciacion({ ...base, precio: 0, rentaAnual: 50000 });
  assert.ok(c.filas.filter(f => f.tipo !== 'renting').every(f => !f.ok));   // sin precio no hay compra posible
});

/* ---------- Enfoque de demanda A / B ---------- */
test('enfoque B sin demanda adicional es idéntico a A: no inventa ingresos por poder triturar más', () => {
  const e = M.enfoqueDemanda({ ...base, precioServicio: 12, tonAnuales: 30000 }, 0);
  assert.equal(e.vanA, e.vanB);
  assert.equal(e.ingresosAdicionales, 0);
  assert.equal(e.tratA, e.tratB);
  assert.ok(e.ociosaA > 0 && e.necesariaParaOcupar > 0);
});

test('enfoque B con demanda adicional justificada: más toneladas, ingresos y VAN; costes variables proporcionales', () => {
  const p = { ...base, precioServicio: 12, tonAnuales: 30000 };
  const e = M.enfoqueDemanda(p, 20000);
  assert.equal(e.tratB, 50000);
  assert.equal(e.adicionalTratado, 20000);
  assert.ok(Math.abs(e.ingresosAdicionales - 20000 * 12) < 1e-6);
  assert.ok(e.rB.anios[0].opex > e.rA.anios[0].opex);          // trabajar más horas cuesta
  assert.ok(e.deltaVan > 0);
  assert.ok(e.ocupacionB > e.ocupacionA);
});

test('enfoque B: la demanda adicional no puede superar la capacidad (se recorta y queda demanda no atendida)', () => {
  const p = { ...base, precioServicio: 12, tonAnuales: 30000 };
  const e = M.enfoqueDemanda(p, 500000);
  assert.equal(e.tratB, e.cap);
  assert.ok(e.noAtendidaB > 0);
  assert.ok(e.ociosaB < 1e-6);
});

test('enfoque B: el VAN a plena capacidad es solo informativo y no altera el resultado contabilizado', () => {
  const p = { ...base, precioServicio: 12, tonAnuales: 30000 };
  const e = M.enfoqueDemanda(p, 0);
  assert.ok(e.vanPleno > e.vanA);
  assert.equal(e.vanB, e.vanA);
});

test('enfoque B: producción nula o datos ausentes devuelven error sin dividir por cero', () => {
  const e = M.enfoqueDemanda({ ...base, tphEfectivo: 0 }, 1000);
  assert.equal(e.ok, false);
});

test('enfoque B con demanda base mayor que la capacidad: A y B tratan lo mismo y la capacidad ociosa es cero', () => {
  const e = M.enfoqueDemanda({ ...base, precioServicio: 12, tonAnuales: 500000 }, 10000);
  assert.equal(e.tratA, e.tratB);
  assert.equal(e.deltaVan, 0);
  assert.ok(e.ociosaA < 1e-6);
});

/* ---------- IVA ---------- */
const conIva = (o) => ({ ...base, precioServicio: 12, impuesto: 25, residualPct: 10, ...o });

test('IVA 100 % recuperable: no cambia ningún indicador, solo informa de la caja a adelantar', () => {
  const a = M.calcular(conIva({}));
  const b = M.calcular(conIva({ ivaPct: 21, ivaRecuperablePct: 100, ivaDesfaseMeses: 3 }));
  assert.equal(a.indicadores.van, b.indicadores.van);
  assert.equal(a.indicadores.tco, b.indicadores.tco);
  assert.equal(b.iva.inversionNoRecuperable, 0);
  const inv = a.inversion.total;
  assert.ok(Math.abs(b.iva.inversionRecuperable - inv * 0.21) < 1e-6);
  const sujeto = b.opex.lineas.filter(l => !['Mano de obra operativa', 'Seguros', 'Personal fijo'].includes(l.concepto)).reduce((t, l) => t + l.importe, 0);
  assert.ok(Math.abs(b.iva.necesidadCaja - (inv * 0.21 + sujeto * 0.21 * 3 / 12)) < 1e-6);
});

test('IVA 0 % recuperable: encarece la inversión y los gastos sujetos, no la mano de obra ni los seguros', () => {
  const p0 = conIva({ seguroActivo: true, seguroPct: 1 });
  const a = M.calcular(p0);
  const b = M.calcular({ ...p0, ivaPct: 21, ivaRecuperablePct: 0 });
  assert.ok(Math.abs(b.inversion.total - a.inversion.total * 1.21) < 1e-6);
  const linea = (r, c) => r.opex.lineas.find(l => l.concepto === c).importe;
  assert.ok(Math.abs(linea(b, 'Combustible') - linea(a, 'Combustible') * 1.21) < 1e-6);
  assert.ok(Math.abs(linea(b, 'Mantenimiento (provisión anual, hipótesis)') - linea(a, 'Mantenimiento (provisión anual, hipótesis)') * 1.21) < 1e-6);
  assert.equal(linea(b, 'Mano de obra operativa'), linea(a, 'Mano de obra operativa'));
  assert.equal(linea(b, 'Seguros'), linea(a, 'Seguros'));
  assert.ok(b.indicadores.van < a.indicadores.van);
  assert.ok(b.indicadores.tco > a.indicadores.tco);
});

test('IVA parcialmente recuperable (prorrata): el coste crece en proporción a la parte no recuperable', () => {
  const a = M.calcular(conIva({}));
  const full = M.calcular(conIva({ ivaPct: 21, ivaRecuperablePct: 0 }));
  const mitad = M.calcular(conIva({ ivaPct: 21, ivaRecuperablePct: 50 }));
  const d = r => r.inversion.total - a.inversion.total;
  assert.ok(Math.abs(d(mitad) - d(full) / 2) < 1e-6);
  assert.ok(mitad.indicadores.van < a.indicadores.van && mitad.indicadores.van > full.indicadores.van);
});

test('IVA no recuperable: el valor residual se calcula sobre el precio sin IVA', () => {
  const b = M.calcular(conIva({ ivaPct: 21, ivaRecuperablePct: 0, residualPct: 10 }));
  assert.ok(Math.abs(b.financiacion.resid - 0.10 * b.inversion.base) < 1e-6);
  const m = M.calcular(conIva({ ivaPct: 21, ivaRecuperablePct: 0, depMercadoPct: 10 }));
  assert.ok(Math.abs(m.financiacion.resid - m.inversion.base * Math.pow(0.9, 5)) < 1e-6);
});

test('IVA no recuperable: la amortización contable incluye el IVA capitalizado', () => {
  const a = M.calcular(conIva({}));
  const b = M.calcular(conIva({ ivaPct: 21, ivaRecuperablePct: 0 }));
  const C = b.inversion.total;
  assert.ok(Math.abs(b.anios[0].dep - (C - b.financiacion.resid) / 10) < 1e-6);
  assert.ok(b.anios[0].dep > a.anios[0].dep);
});

test('IVA en renting: la cuota anual se encarece solo si el IVA no es recuperable', () => {
  const r0 = M.calcular(conIva({ financiacion: 'renting', rentaAnual: 90000 }));
  const rr = M.calcular(conIva({ financiacion: 'renting', rentaAnual: 90000, ivaPct: 21, ivaRecuperablePct: 100 }));
  const rn = M.calcular(conIva({ financiacion: 'renting', rentaAnual: 90000, ivaPct: 21, ivaRecuperablePct: 0 }));
  assert.equal(r0.indicadores.van, rr.indicadores.van);
  assert.ok(Math.abs(rn.financiacion.rentaAnual - 90000 * 1.21) < 1e-6);
  assert.ok(rn.indicadores.van < r0.indicadores.van);
  assert.equal(rn.inversion.ivaNR, 0);                 // en renting no hay IVA de compra
});

test('IVA en leasing: se aplica a las cuotas y no a la compra', () => {
  const l0 = M.calcular(conIva({ financiacion: 'leasing' }));
  const ln = M.calcular(conIva({ financiacion: 'leasing', ivaPct: 21, ivaRecuperablePct: 0 }));
  assert.equal(ln.inversion.total, l0.inversion.total);
  const cuotas = l0.financiacion.filas.reduce((s, f) => s + f.cuota, 0);
  const extraOpex = ln.anios.reduce((s, a) => s + a.opex, 0) - l0.anios.reduce((s, a) => s + a.opex, 0);
  // además del IVA de las cuotas (21 %) están los gastos de operación sujetos a IVA
  assert.ok(extraOpex > cuotas * 0.21);
  assert.ok(ln.indicadores.vanAccionista < l0.indicadores.vanAccionista);
});

test('IVA en eventos extraordinarios y valores fuera de rango', () => {
  const ev = [{ anio: 2, tipo: 'reparacion', importe: 10000 }];
  const a = M.calcular(conIva({ eventos: ev }));
  const b = M.calcular(conIva({ eventos: ev, ivaPct: 21, ivaRecuperablePct: 0 }));
  assert.ok(Math.abs(b.anios[1].extra - 12100) < 1e-6);
  assert.equal(a.anios[1].extra, 10000);
  assert.equal(M.calcular(conIva({ ivaPct: 150 })).ok, false);
  assert.equal(M.calcular(conIva({ ivaPct: 21, ivaRecuperablePct: 120 })).ok, false);
});

test('conciliación con IVA no recuperable: coste total = suma de partes con IVA', () => {
  const p = conIva({ ivaPct: 21, ivaRecuperablePct: 0, residualPct: 0, impuesto: 0 });
  const r = M.calcular(p);
  const opex = r.anios.reduce((s, a) => s + a.opex, 0);
  assert.ok(Math.abs(r.indicadores.tco - (r.inversion.total + opex + r.indicadores.costeFinanciero)) < 1e-4);
  // con impuesto 0 y sin residual, flujo acumulado del proyecto = ingresos − opex − inversión (con IVA)
  const ing = r.anios.reduce((s, a) => s + a.ingresos, 0);
  const acum = r.indicadores.flujoAcumulado[r.indicadores.flujoAcumulado.length - 1];
  assert.ok(Math.abs(acum - (ing - opex - r.inversion.total)) < 1e-4);
});

test('comparar compra y renting con IVA no recuperable usa los mismos criterios', () => {
  const c = M.compararFinanciacion(conIva({ rentaAnual: 90000, ivaPct: 21, ivaRecuperablePct: 0 }));
  assert.ok(c.filas.every(f => f.ok));
  const c0 = M.compararFinanciacion(conIva({ rentaAnual: 90000 }));
  const por = (cc, t) => cc.filas.find(f => f.tipo === t);
  assert.ok(por(c, 'contado').van < por(c0, 'contado').van);
  assert.ok(por(c, 'renting').van < por(c0, 'renting').van);
});
