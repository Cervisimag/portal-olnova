// Pruebas de estructura del exportador a Excel. Ejecutar: node --test tests/excel.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('../js/excel.js');
const M = require('../js/motor.js');

const p = { precio: 400000, descuentoPct: 0, transporte: 0, puestaEnMarcha: 0, formacion: 0, opcionales: 0, financiacion: 'prestamo', energia: 'diesel',
  tonAnuales: 20000, horasDia: 10, diasAnio: 220, disponibilidad: 85, utilizacion: 80, tphEfectivo: 50, consumoLh: 40, precioCombustible: 1.35, consumoKwh: 0, precioKwh: 0,
  adblueEurH: 0, desgasteEurH: 0, lubFiltrosEurH: 0, manipulacionEurH: 0, otrosConsumiblesEurH: 0, operarios: 1, costeHoraPersonal: 30, mantModo: 'pct', mantPct: 6, mantEurH: 0,
  mantContratoAnual: 0, seguroActivo: false, seguroPct: 0, administracionAnual: 0, alquilerAnual: 0, personalFijoAnual: 0, disponibilidadAnual: 0, otrosFijosAnual: 0,
  precioServicio: 12, ingresoMaterial: 0, horizonte: 5, inflacion: 0, envejecimientoMant: 0, tasaDescuento: 8, impuesto: 25, residualPct: 0, vidaUtil: 10, capitalCirculante: 0,
  tin: 6, plazo: 5, carencia: 0, comisionPct: 0, entradaPct: 20, opcionCompraPct: 10, rentaAnual: 0, material: 'RSU' };
const campos = Object.keys(p).filter(k => !['material', 'seguroActivo', 'precio', 'tphEfectivo', 'consumoLh', 'consumoKwh', 'energia'].includes(k)).map(k => ({ k, label: k, unit: '' }));
const construir = () => X.construir({ p, sel: { src: { precio: 'manual', tph: 'manual', consumo: 'manual' } }, maq: { marca: 'OLNOVA', modelo: '75 DK' },
  escenario: 'Base', campos, shared: {}, comparativa: [{ nombre: 'A', r: M.calcular(p) }] });

test('el libro tiene las cinco hojas esperadas', () => {
  assert.deepEqual(construir().map(h => h.nombre), ['Resumen', 'Hipotesis', 'Calculo', 'Proyeccion', 'Comparador']);
});

test('las hojas de cálculo contienen fórmulas, no solo valores', () => {
  const xml = construir().map(h => h.xml()).join('');
  assert.ok((xml.match(/<f>/g) || []).length > 300);
  assert.ok(xml.includes('PMT('));
  assert.ok(xml.includes('NPV('));
  assert.ok(xml.includes('IRR('));
});

test('el zip se genera con firma y entradas correctas', async () => {
  const blob = X.libro(construir());
  const buf = Buffer.from(await blob.arrayBuffer());
  assert.equal(buf.readUInt32LE(0), 0x04034b50);                       // firma de cabecera local
  assert.equal(buf.readUInt32LE(buf.length - 22), 0x06054b50);         // fin de directorio central
  const texto = buf.toString('latin1');
  ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet5.xml'].forEach(n => assert.ok(texto.includes(n), n));
});

test('las celdas de entrada llevan validación de lista donde hay opciones fijas', () => {
  const H = construir().find(h => h.nombre === 'Hipotesis');
  assert.ok(H.validaciones.length === 3);
});

const construirConVistas = () => {
  const pp = { ...p, rentaAnual: 90000 };
  const enf = M.enfoqueDemanda({ ...pp, financiacion: 'contado' }, 20000);
  return X.construir({ p: pp, sel: { src: { precio: 'manual', tph: 'manual', consumo: 'manual' } }, maq: { marca: 'OLNOVA', modelo: '75 DK' },
    escenario: 'Base', campos, shared: {}, comparativa: [{ nombre: 'A', r: M.calcular(pp) }],
    compra: M.compararFinanciacion(pp), enfoques: [{ nombre: 'M-75', e: enf }, { nombre: 'Sin datos', e: M.enfoqueDemanda({ ...pp, tphEfectivo: 0 }, 0) }] });
};

test('con las vistas nuevas el libro añade Comprar-Alquilar y Enfoque-Demanda', () => {
  assert.deepEqual(construirConVistas().map(h => h.nombre), ['Resumen', 'Hipotesis', 'Calculo', 'Proyeccion', 'Comparador', 'Comprar-Alquilar', 'Enfoque-Demanda']);
});

test('Enfoque-Demanda tiene fórmulas de capacidad y los VAN del motor', () => {
  const E = construirConVistas().find(h => h.nombre === 'Enfoque-Demanda');
  const xml = E.xml();
  assert.ok((xml.match(/<f>/g) || []).length >= 9);
  assert.ok(xml.includes('MIN(B4,B5+B6)'));
  const e = M.enfoqueDemanda({ ...p, rentaAnual: 90000, financiacion: 'contado' }, 20000);
  assert.ok(xml.includes(`<v>${+e.vanB.toFixed(4)}</v>`));
  assert.ok(xml.includes('Faltan datos'));
});

test('Comprar-Alquilar contiene los VAN del accionista, la cuota de equilibrio y el flujo acumulado', () => {
  const Q = construirConVistas().find(h => h.nombre === 'Comprar-Alquilar');
  const xml = Q.xml();
  const c = M.compararFinanciacion({ ...p, rentaAnual: 90000 });
  for (const f of c.filas.filter(x => x.ok)) assert.ok(xml.includes(`<v>${+f.van.toFixed(6)}</v>`), f.tipo);
  assert.ok(xml.includes('Sin inversión inicial'));
  assert.ok(xml.includes('Frente a compra al contado'));
});

test('el libro con siete hojas genera el zip con todas las entradas', async () => {
  const buf = Buffer.from(await X.libro(construirConVistas()).arrayBuffer());
  const t = buf.toString('latin1');
  assert.ok(t.includes('xl/worksheets/sheet7.xml'));
  assert.ok(t.includes('Enfoque-Demanda') && t.includes('Comprar-Alquilar'));
});
