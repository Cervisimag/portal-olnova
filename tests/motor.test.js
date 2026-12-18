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
