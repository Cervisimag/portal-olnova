/* Motor de cálculo económico para trituradoras.
   Funciones puras, sin DOM. Importes sin IVA. Porcentajes introducidos en % (ej. 6 = 6 %).
   Uso en navegador: window.Motor. Uso en Node: require('./js/motor.js'). */
(function (root) {
  'use strict';

  const num = (x, d = 0) => (typeof x === 'number' && isFinite(x) ? x : d);
  const pos = x => Math.max(0, num(x));
  const pct = x => pos(x) / 100;

  /* ---------- 1. Horas y producción ---------- */
  function horas(p) {
    const hs = pos(p.horasDia) * pos(p.diasAnio);          // horas programadas
    const ha = hs * pct(p.disponibilidad);                  // horas disponibles
    const hp = ha * pct(p.utilizacion);                     // horas productivas (capacidad)
    const tph = pos(p.tphEfectivo);
    const dem = pos(p.tonAnuales);
    const hNec = tph > 0 ? dem / tph : null;                // horas necesarias para la demanda
    const hUso = hNec == null ? 0 : Math.min(hp, hNec);     // horas realmente operadas
    const cap = hp * tph;                                   // capacidad anual
    const trat = Math.min(cap, dem);                        // toneladas realmente tratadas
    return {
      hs, ha, hp, hNec, hUso, cap, trat,
      insuficiente: cap < dem,
      sobrada: hNec != null && hNec < hp
    };
  }

  /* ---------- IVA ----------
     Los importes de entrada son SIN IVA. Con ivaPct > 0:
     · IVA recuperable (ivaRecuperablePct, por defecto 100 %): no es coste; solo obliga a adelantar caja (se informa aparte).
     · IVA no recuperable: es coste. Se suma a la inversión de compra (y se amortiza) y a los gastos sujetos a IVA
       (todas las líneas de OPEX salvo mano de obra, seguros y personal fijo), a los eventos extraordinarios y a las cuotas de renting/alquiler y de leasing.
     Las ventas del servicio llevan IVA repercutido que se traslada al cliente: no afecta al resultado. */
  function ivaTasas(p) {
    const iva = Math.min(1, pct(p.ivaPct));
    const rec = p.ivaRecuperablePct == null || !isFinite(p.ivaRecuperablePct) ? 1 : Math.min(1, pct(p.ivaRecuperablePct));
    return { iva, rec, nr: iva * (1 - rec), lag: Math.min(24, pos(p.ivaDesfaseMeses)) };
  }
  const EXENTAS_IVA = ['Mano de obra operativa', 'Seguros', 'Personal fijo'];

  /* ---------- 2. Inversión ---------- */
  function inversion(p) {
    const neto = pos(p.precio) * (1 - Math.min(100, pos(p.descuentoPct)) / 100);
    const base = neto + pos(p.transporte) + pos(p.puestaEnMarcha) + pos(p.formacion) + pos(p.opcionales);
    const t = ivaTasas(p), tipo = p.financiacion || 'contado';
    const conIVAcompra = !(tipo === 'leasing' || tipo === 'renting' || tipo === 'operativo');   // en leasing y renting el IVA va en las cuotas
    const ivaTotal = conIVAcompra ? base * t.iva : 0, ivaNR = conIVAcompra ? base * t.nr : 0;
    return { neto, base, total: base + ivaNR, ivaTotal, ivaNR, ivaRec: ivaTotal - ivaNR };
  }

  /* ---------- 3. Costes del primer año (OPEX) ----------
     Cada línea: {grupo: 'variable'|'fijo', concepto, importe, envejece}.
     El mantenimiento se toma de UN solo modo (horas, % anual o contrato) para no duplicarlo. */
  function costesAnio1(p, h, inv) {
    const H = h.hUso;
    const L = [];
    const tv = ivaTasas(p);
    let ivaNR1 = 0, ivaRec1 = 0;
    const add = (grupo, concepto, importe, envejece = false) => {
      const neto = pos(importe), sujeta = !EXENTAS_IVA.includes(concepto);
      if (sujeta) { ivaNR1 += neto * tv.nr; ivaRec1 += neto * tv.iva * tv.rec; }
      L.push({ grupo, concepto, importe: neto * (sujeta ? 1 + tv.nr : 1), envejece });
    };

    if (p.energia === 'electrico') {
      add('variable', 'Electricidad', pos(p.consumoKwh) * pos(p.precioKwh) * H);
    } else {
      add('variable', 'Combustible', pos(p.consumoLh) * pos(p.precioCombustible) * H);
      add('variable', 'AdBlue', pos(p.adblueEurH) * H);
    }
    add('variable', 'Cuchillas y elementos de desgaste', pos(p.desgasteEurH) * H);
    add('variable', 'Lubricantes y filtros', pos(p.lubFiltrosEurH) * H);
    add('variable', 'Manipulación y alimentación', pos(p.manipulacionEurH) * H);
    add('variable', 'Otros consumibles', pos(p.otrosConsumiblesEurH) * H);
    add('variable', 'Mano de obra operativa', pos(p.operarios) * pos(p.costeHoraPersonal) * H);

    if (p.mantModo === 'horas') add('variable', 'Mantenimiento y reparaciones (por hora)', pos(p.mantEurH) * H, true);
    else if (p.mantModo === 'contrato') add('fijo', 'Contrato de mantenimiento', p.mantContratoAnual, true);
    else add('fijo', 'Mantenimiento (provisión anual, hipótesis)', pct(p.mantPct) * inv.neto, true);

    if (p.seguroActivo) add('fijo', 'Seguros', pct(p.seguroPct) * inv.neto);
    add('fijo', 'Costes administrativos', p.administracionAnual);
    add('fijo', 'Alquiler de instalaciones', p.alquilerAnual);
    add('fijo', 'Personal fijo', p.personalFijoAnual);
    add('fijo', 'Costes de disponibilidad', p.disponibilidadAnual);
    add('fijo', 'Otros gastos generales', p.otrosFijosAnual);

    const variable = L.filter(l => l.grupo === 'variable').reduce((s, l) => s + l.importe, 0);
    const fijo = L.filter(l => l.grupo === 'fijo').reduce((s, l) => s + l.importe, 0);
    return { lineas: L, variable, fijo, total: variable + fijo, ivaNR1, ivaRec1 };
  }

  /* ---------- 4. Financiación ----------
     Cuadro de amortización: carencia de solo intereses, anualidad constante y valor residual (balón) al final. */
  function cuadro(L, r, n, g, B) {
    const m = n - g;
    let A;
    if (r === 0) A = (L - B) / m;
    else A = (L - B / Math.pow(1 + r, m)) * r / (1 - 1 / Math.pow(1 + r, m));
    const filas = [];
    let saldo = L;
    for (let t = 1; t <= n; t++) {
      const interes = saldo * r;
      let amort;
      if (t <= g) amort = 0;
      else amort = A - interes;
      if (t === n) amort = saldo;                 // cancela el saldo en el último año (incluye el balón)
      const cuota = interes + amort;
      const saldoFin = saldo - amort;
      filas.push({ t, saldoIni: saldo, interes, amortizacion: amort, cuota, saldoFin: Math.abs(saldoFin) < 1e-6 ? 0 : saldoFin });
      saldo = saldoFin;
    }
    return filas;
  }

  function plan(p, inv) {
    const tipo = p.financiacion || 'contado';
    const C = inv.total;
    const Cb = inv.base != null ? inv.base : inv.total;           // el valor de mercado se refiere al precio sin IVA
    const tv = ivaTasas(p);
    const out = { tipo, entrada: 0, principal: 0, filas: [], comisiones: 0, rentaAnual: 0, venta: 0, propiedad: true, resid: 0 };
    const Nh = Math.max(1, Math.min(15, Math.round(pos(p.horizonte))));
    const dm = pct(p.depMercadoPct);          // pérdida anual de valor de mercado; si es > 0 sustituye al % de residual fijo
    const resid = dm > 0 ? Cb * Math.pow(1 - Math.min(dm, 1), Nh) : pct(p.residualPct) * Cb;
    out.resid = resid;

    if (tipo === 'contado') {
      out.entrada = C;
      out.venta = resid;
    } else if (tipo === 'renting' || tipo === 'operativo') {
      out.propiedad = false;
      out.rentaAnual = pos(p.rentaAnual) * (1 + tv.nr);
    } else {
      // prestamo | leasing | personalizada
      const ent = pct(p.entradaPct) * C;
      const L = Math.max(0, C - ent);
      const n = Math.max(1, Math.round(pos(p.plazo)));
      const g = Math.min(Math.max(0, Math.round(pos(p.carencia))), n - 1);
      let B = 0;
      if (tipo === 'leasing') B = pct(p.opcionCompraPct) * C;       // opción de compra
      if (tipo === 'personalizada') B = resid;                       // balón = valor residual pactado
      out.entrada = ent;
      out.principal = L;
      out.comisiones = pct(p.comisionPct) * L;
      out.filas = cuadro(L, pct(p.tin), n, g, B);
      out.balon = B;
      // En leasing con opción de compra la máquina se queda en propiedad: no hay venta.
      // En préstamo y personalizada la máquina es propia y se vende/valora al final.
      out.venta = tipo === 'leasing' ? 0 : resid;
    }
    return out;
  }

  /* ---------- 5. Indicadores financieros ---------- */
  function vpn(flujos, r) {
    return flujos.reduce((s, c, t) => s + c / Math.pow(1 + r, t), 0);
  }

  function biseccion(f, a, b) {
    let fa = f(a);
    for (let i = 0; i < 200; i++) {
      const m = (a + b) / 2, fm = f(m);
      if (Math.sign(fm) === Math.sign(fa)) { a = m; fa = fm; } else b = m;
    }
    return (a + b) / 2;
  }

  // Devuelve {valor, multiple}. valor = null si no hay solución en (-90 %, 1000 %).
  function tir(flujos) {
    if (!flujos.some(c => c > 0) || !flujos.some(c => c < 0)) return { valor: null, multiple: false };
    const f = x => vpn(flujos, x);
    const steps = 800, lo = -0.9, hi = 10;
    let prevX = lo, prevF = f(lo), raiz = null, cambios = 0;
    for (let i = 1; i <= steps; i++) {
      const x = lo + (hi - lo) * i / steps, fx = f(x);
      if (isFinite(fx) && isFinite(prevF) && Math.sign(fx) !== Math.sign(prevF) && fx !== 0 && prevF !== 0) {
        cambios++;
        if (raiz == null) raiz = biseccion(f, prevX, x);
      }
      prevX = x; prevF = fx;
    }
    return { valor: raiz, multiple: cambios > 1 };
  }

  // Años hasta recuperar la inversión (interpolado). null si no se recupera o no hay inversión.
  function payback(flujos, r = 0) {
    if (!(flujos[0] < 0)) return null;
    let cum = 0;
    for (let t = 0; t < flujos.length; t++) {
      const cf = flujos[t] / Math.pow(1 + r, t);
      const antes = cum;
      cum += cf;
      if (t > 0 && cum >= 0 && antes < 0 && cf > 0) return (t - 1) + (-antes) / cf;
    }
    return null;
  }

  /* ---------- 6. Cálculo completo ---------- */
  const ERR_TIPOS = ['prestamo', 'leasing', 'personalizada'];

  function validar(p) {
    const e = [];
    const tipo = p.financiacion || 'contado';
    if (tipo === 'renting' || tipo === 'operativo') {
      if (!(pos(p.rentaAnual) > 0)) e.push('Falta la cuota anual de renting/alquiler');
    } else if (!(pos(p.precio) > 0)) e.push('Falta el precio de adquisición');
    if (!(pos(p.tphEfectivo) > 0)) e.push('Falta la producción efectiva (t/h)');
    if (pos(p.ivaPct) > 100) e.push('El IVA no puede superar el 100 %');
    if (p.ivaRecuperablePct != null && (num(p.ivaRecuperablePct) < 0 || num(p.ivaRecuperablePct) > 100)) e.push('El porcentaje de IVA recuperable debe estar entre 0 y 100');
    if (!(pos(p.tonAnuales) > 0)) e.push('Faltan las toneladas anuales a procesar');
    if (!(pos(p.horasDia) > 0 && pos(p.horasDia) <= 24)) e.push('Horas de trabajo al día fuera de rango (0–24)');
    if (!(pos(p.diasAnio) > 0 && pos(p.diasAnio) <= 366)) e.push('Días de trabajo al año fuera de rango (1–366)');
    if (!(pct(p.disponibilidad) > 0 && pct(p.disponibilidad) <= 1)) e.push('Disponibilidad fuera de rango (0–100 %)');
    if (!(pct(p.utilizacion) > 0 && pct(p.utilizacion) <= 1)) e.push('Utilización efectiva fuera de rango (0–100 %)');
    if (p.energia === 'electrico') {
      if (!(pos(p.consumoKwh) > 0 && pos(p.precioKwh) > 0)) e.push('Faltan consumo eléctrico (kWh/h) y precio de la electricidad');
    } else if (!(pos(p.consumoLh) > 0 && pos(p.precioCombustible) > 0)) {
      e.push('Faltan consumo (l/h) y precio del combustible');
    }
    const H = Math.round(pos(p.horizonte));
    if (!(H >= 1 && H <= 15)) e.push('El horizonte debe estar entre 1 y 15 años');
    if (ERR_TIPOS.includes(tipo)) {
      if (!(pos(p.plazo) >= 1)) e.push('El plazo de financiación debe ser de al menos 1 año');
      if (pos(p.carencia) >= pos(p.plazo) && pos(p.plazo) >= 1) e.push('La carencia debe ser menor que el plazo');
    }
    return e;
  }

  function calcular(p) {
    const errores = validar(p);
    if (errores.length) return { ok: false, errores, avisos: [] };
    const avisos = [];
    const h = horas(p);
    const inv = inversion(p);
    const fin = plan(p, inv);
    const N = Math.max(1, Math.min(15, Math.round(pos(p.horizonte))));
    const tv = ivaTasas(p);
    const infl = pct(p.inflacion), aging = pct(p.envejecimientoMant), imp = pct(p.impuesto), r = pct(p.tasaDescuento);
    const vida = Math.max(1, Math.round(pos(p.vidaUtil || 10)));
    const o1 = costesAnio1(p, h, inv);
    const ingUnit = pos(p.precioServicio) + pos(p.ingresoMaterial);
    const rev1 = h.trat * ingUnit;
    const owned = fin.propiedad;
    const C = owned ? inv.total : 0;
    const dep = owned ? (C - fin.resid) / vida : 0;
    const wc = pos(p.capitalCirculante);

    if (h.insuficiente) avisos.push('La capacidad anual no alcanza la demanda: solo se tratan ' + Math.round(h.trat).toLocaleString('es-ES') + ' t.');
    if (h.sobrada) avisos.push('El volumen no ocupa toda la máquina: se operan ' + Math.round(h.hUso).toLocaleString('es-ES') + ' h de ' + Math.round(h.hp).toLocaleString('es-ES') + ' h productivas. Los costes fijos se mantienen.');
    if (!p.seguroActivo) avisos.push('Seguros no incluidos: introduzca la póliza para un OPEX completo.');
    if (!(pos(p.precioServicio) > 0)) avisos.push('Sin precio de venta del servicio: los ingresos son cero.');

    const eventos = Array.isArray(p.eventos) ? p.eventos.filter(e => e && num(e.anio) >= 1 && Math.round(num(e.anio)) <= N) : [];
    const veOk = typeof p.variacionEnergia === 'number' && isFinite(p.variacionEnergia);
    const anios = [];
    for (let t = 1; t <= N; t++) {
      const g = Math.pow(1 + infl, t - 1);
      const ge = veOk ? Math.pow(1 + p.variacionEnergia / 100, t - 1) : g;   // energía: variación propia si se indica
      const ag = Math.pow(1 + aging, t - 1);
      const ev = eventos.filter(e => Math.round(e.anio) === t);
      const dias = ev.reduce((s, e) => s + pos(e.dias), 0);                  // paradas programadas: días sin producción
      const extra = ev.reduce((s, e) => s + pos(e.importe), 0) * (1 + tv.nr);   // sustituciones y reparaciones extraordinarias (con IVA no recuperable)
      const ht = dias > 0 ? horas(Object.assign({}, p, { diasAnio: Math.max(0, pos(p.diasAnio) - dias) })) : h;
      const ot = dias > 0 ? costesAnio1(p, ht, inv) : o1;
      const ingresos = ht.trat * ingUnit * g;
      let opex = 0;
      for (const l of ot.lineas) {
        const energ = l.concepto === 'Combustible' || l.concepto === 'Electricidad';
        opex += l.importe * (energ ? ge : g) * (l.envejece ? ag : 1);
      }
      opex += extra;
      if (!owned) opex += fin.rentaAnual;                     // renting: cuota de alquiler como gasto operativo
      const fila = fin.filas.find(f => f.t === t) || { interes: 0, cuota: 0, amortizacion: 0 };
      if (fin.tipo === 'leasing') opex += tv.nr * fila.cuota;   // IVA no recuperable de la cuota de leasing
      const ebitda = ingresos - opex;
      const depT = t <= vida ? dep : 0;
      const ebit = ebitda - depT;
      const comis = t === 1 ? fin.comisiones : 0;
      const ebt = ebit - fila.interes - comis;
      const impuesto = imp * Math.max(0, ebt);
      const bn = ebt - impuesto;
      const cierre = t === N ? fin.venta + wc : 0;
      const flujoProyecto = ebitda - imp * Math.max(0, ebit) + cierre;
      const flujoAccionista = ebitda - impuesto - fila.cuota - comis + cierre;
      anios.push({ t, ingresos, opex, extra, trat: ht.trat, hUso: ht.hUso, ebitda, dep: depT, ebit, intereses: fila.interes, comisiones: comis,
                   cuota: fila.cuota, ebt, impuesto, bn, flujoProyecto, flujoAccionista });
    }

    const flujosP = [-(C + wc)].concat(anios.map(a => a.flujoProyecto));
    const flujosA = [-(fin.entrada + wc)].concat(anios.map(a => a.flujoAccionista));
    const sum = k => anios.reduce((s, a) => s + a[k], 0);
    const bnMedio = sum('bn') / N;
    const nopatMedio = anios.reduce((s, a) => s + a.ebit * (1 - imp), 0) / N;
    const tirP = tir(flujosP), tirA = tir(flujosA);
    const totalTon = h.trat * N;
    const costeFin = sum('intereses') + sum('comisiones');
    const tcoTotal = (owned ? C : 0) + sum('opex') + costeFin - (owned ? fin.venta : 0);
    const energia = o1.lineas.filter(l => l.concepto === 'Combustible' || l.concepto === 'Electricidad').reduce((s, l) => s + l.importe, 0);
    const varTon = h.hUso > 0 && pos(p.tphEfectivo) > 0 ? (o1.variable / h.hUso) / pos(p.tphEfectivo) : 0;
    const contrib = ingUnit - varTon;
    const fijoAnual = o1.fijo;
    const depAnio1 = owned ? dep : 0;
    const intAnio1 = fin.filas.length ? fin.filas[0].interes + fin.comisiones : 0;
    if (tirP.multiple || tirA.multiple) avisos.push('Varias soluciones para la TIR: se prioriza el VAN.');

    return {
      ok: true, errores: [], avisos,
      horas: h, inversion: inv, financiacion: fin, opex: o1,
      iva: {
        pct: tv.iva, recuperable: tv.rec, noRecuperableTasa: tv.nr, desfaseMeses: tv.lag,
        inversionTotal: inv.ivaTotal, inversionNoRecuperable: inv.ivaNR, inversionRecuperable: inv.ivaRec,
        opexNoRecuperableAnio1: o1.ivaNR1,
        // caja que hay que adelantar hasta que Hacienda devuelve el IVA recuperable (informativo; no entra en el VAN)
        necesidadCaja: inv.ivaRec + (o1.ivaRec1 + (fin.propiedad ? 0 : pos(p.rentaAnual) * tv.iva * tv.rec)) * tv.lag / 12
      },
      anios,
      indicadores: {
        ebitdaAnio1: anios[0].ebitda,
        margenEbitda: rev1 > 0 ? anios[0].ebitda / rev1 : null,
        ebitMedio: anios.reduce((s, a) => s + a.ebit, 0) / N,
        beneficioNetoMedio: bnMedio,
        roi: owned && inv.total > 0 ? bnMedio / inv.total : null,
        roic: owned && inv.total + wc > 0 ? nopatMedio / (inv.total + wc) : null,
        payback: payback(flujosP, 0),
        paybackDescontado: payback(flujosP, r),
        van: vpn(flujosP, r),
        tir: tirP.valor,
        tirAccionista: tirA.valor,
        vanAccionista: vpn(flujosA, r),
        paybackAccionista: payback(flujosA, 0),
        flujosAccionista: flujosA,
        flujoAccionistaAcumulado: flujosA.map((c, i, arr) => arr.slice(0, i + 1).reduce((s2, x) => s2 + x, 0)),
        costeFinanciero: costeFin,
        tco: tcoTotal,
        tcoTon: totalTon > 0 ? tcoTotal / totalTon : null,
        opexPorHoraProgramada: h.hs > 0 ? o1.total / h.hs : null,
        opexPorHoraOperada: h.hUso > 0 ? o1.total / h.hUso : null,
        opexPorTonelada: h.trat > 0 ? o1.total / h.trat : null,
        energiaPorTonelada: h.trat > 0 ? energia / h.trat : null,
        puntoEquilibrio: contrib > 0 ? fijoAnual / contrib : null,
        puntoEquilibrioAmortizacion: contrib > 0 ? (fijoAnual + depAnio1 + intAnio1) / contrib : null,
        flujoAcumulado: flujosP.map((c, i, arr) => arr.slice(0, i + 1).reduce((s, x) => s + x, 0))
      },
      flujos: { proyecto: flujosP, accionista: flujosA }
    };
  }

  /* ---------- 7. Escenarios (multiplicadores editables sobre el caso base) ---------- */
  const ESCENARIOS = {
    conservador: { tphEfectivo: 0.9, tonAnuales: 0.9, precioCombustible: 1.15, mantPct: 1.15, mantEurH: 1.15, precioServicio: 0.95, horasDia: 0.9, disponibilidad: 0.95, tin: 1.1, residualPct: 0.8 },
    base:        { tphEfectivo: 1, tonAnuales: 1, precioCombustible: 1, mantPct: 1, mantEurH: 1, precioServicio: 1, horasDia: 1, disponibilidad: 1, tin: 1, residualPct: 1 },
    optimista:   { tphEfectivo: 1.05, tonAnuales: 1.05, precioCombustible: 0.95, mantPct: 0.95, mantEurH: 0.95, precioServicio: 1.05, horasDia: 1, disponibilidad: 1.03, tin: 0.95, residualPct: 1.1 }
  };

  function aplicarEscenario(p, nombre) {
    const m = ESCENARIOS[nombre] || ESCENARIOS.base;
    const q = Object.assign({}, p);
    q.tphEfectivo = pos(p.tphEfectivo) * m.tphEfectivo;
    q.tonAnuales = pos(p.tonAnuales) * m.tonAnuales;
    q.precioCombustible = pos(p.precioCombustible) * m.precioCombustible;
    q.mantPct = pos(p.mantPct) * m.mantPct;
    q.mantEurH = pos(p.mantEurH) * m.mantEurH;
    q.precioServicio = pos(p.precioServicio) * m.precioServicio;
    q.horasDia = pos(p.horasDia) * m.horasDia;
    q.disponibilidad = Math.min(100, pos(p.disponibilidad) * m.disponibilidad);
    q.tin = pos(p.tin) * m.tin;
    q.residualPct = Math.min(100, pos(p.residualPct) * m.residualPct);
    return q;
  }

  /* ---------- 8. Sensibilidad: tornado, umbrales y curvas ---------- */
  const VARS_SENS = [
    ['tphEfectivo', 'Producción efectiva (t/h)'], ['tonAnuales', 'Toneladas anuales'], ['precioServicio', 'Precio de venta del servicio'],
    ['precioCombustible', 'Precio del combustible'], ['precio', 'Precio de adquisición'], ['horasDia', 'Horas de trabajo al día'],
    ['disponibilidad', 'Disponibilidad mecánica'], ['utilizacion', 'Utilización efectiva'], ['costeHoraPersonal', 'Coste horario de personal'],
    ['mantenimiento', 'Costes de mantenimiento'], ['tin', 'Tipo de interés'], ['residualPct', 'Valor residual']
  ];

  function escalar(p, k, f) {
    const q = Object.assign({}, p);
    if (k === 'mantenimiento') {
      q.mantPct = pos(p.mantPct) * f; q.mantEurH = pos(p.mantEurH) * f; q.mantContratoAnual = pos(p.mantContratoAnual) * f;
    } else {
      q[k] = pos(p[k]) * f;
      if (k === 'disponibilidad' || k === 'utilizacion' || k === 'residualPct') q[k] = Math.min(100, q[k]);
    }
    return q;
  }

  function valorMetrica(r, m) {
    if (!r.ok) return null;
    const I = r.indicadores;
    const v = m === 'ebitda' ? I.ebitdaAnio1 : m === 'tcoTon' ? I.tcoTon : m === 'roi' ? I.roi : m === 'vanAcc' ? I.vanAccionista : m === 'tco' ? I.tco : I.van;
    return v == null || !isFinite(v) ? null : v;
  }

  // Tornado: cada variable se mueve ±variacion (0,1 = ±10 %) y se mide el efecto sobre la métrica. Orden: mayor efecto primero.
  function sensibilidad(p, opc) {
    const o = Object.assign({ variacion: 0.1, metrica: 'van' }, opc || {});
    const base = calcular(p);
    if (!base.ok) return { ok: false, errores: base.errores, filas: [] };
    const v0 = valorMetrica(base, o.metrica);
    const filas = [];
    for (const [k, label] of VARS_SENS) {
      const bajo = valorMetrica(calcular(escalar(p, k, 1 - o.variacion)), o.metrica);
      const alto = valorMetrica(calcular(escalar(p, k, 1 + o.variacion)), o.metrica);
      if (bajo == null || alto == null || v0 == null) continue;
      const swing = Math.abs(alto - bajo);
      if (swing > 1e-9) filas.push({ k, label, bajo, alto, swing });
    }
    filas.sort((a, b) => b.swing - a.swing);
    return { ok: true, base: v0, metrica: o.metrica, variacion: o.variacion, filas };
  }

  // Valor de la variable k para el que la métrica cruza el objetivo (por defecto VAN = 0), por bisección sobre [lo, hi].
  function umbral(p, k, opc) {
    const o = Object.assign({ metrica: 'van', objetivo: 0, lo: null, hi: null }, opc || {});
    const val0 = pos(p[k]);
    const lo = o.lo == null ? 0 : o.lo;
    const hi = o.hi == null ? val0 * 10 : o.hi;
    const f = x => {
      const q = Object.assign({}, p); q[k] = x;
      const v = valorMetrica(calcular(q), o.metrica);
      return v == null ? null : v - o.objetivo;
    };
    let a = lo, b = hi, fa = f(a), fb = f(b);
    if (fa == null || fb == null || Math.sign(fa) === Math.sign(fb)) return null;
    for (let i = 0; i < 100; i++) {
      const m = (a + b) / 2, fm = f(m);
      if (fm == null) return null;
      if (Math.sign(fm) === Math.sign(fa)) { a = m; fa = fm; } else b = m;
    }
    return (a + b) / 2;
  }

  // Curva de la métrica al variar k entre rango[0] y rango[1] veces su valor actual.
  function curva(p, k, opc) {
    const o = Object.assign({ metrica: 'van', puntos: 9, rango: [0.5, 1.5] }, opc || {});
    const out = [];
    for (let i = 0; i < o.puntos; i++) {
      const f = o.rango[0] + (o.rango[1] - o.rango[0]) * i / (o.puntos - 1);
      const x = pos(p[k]) * f;
      const q = Object.assign({}, p); q[k] = x;
      out.push({ x, y: valorMetrica(calcular(q), o.metrica) });
    }
    return out;
  }

  /* ---------- 9. Sustitución de equipo (análisis incremental) ----------
     pA: máquina actual (su precio es el valor de mercado de hoy: coste de oportunidad; el precio histórico es coste hundido).
     pB: máquina de sustitución. Se compara mantener A todo el horizonte frente a venderla en el año Y y comprar B. */
  function sustitucion(pA, pB) {
    const rA = calcular(pA), rB0 = calcular(pB);
    if (!rA.ok || !rB0.ok) return { ok: false, errores: (rA.errores || []).concat(rB0.errores || []) };
    const H = rA.anios.length;
    const r = pct(pA.tasaDescuento);
    const V0 = rA.inversion.total;
    const dm = pct(pA.depMercadoPct);
    const valorA = y => (dm > 0 ? V0 * Math.pow(1 - Math.min(dm, 1), y) : V0 * (1 - (1 - pct(pA.residualPct)) * (y / H)));
    const wcA = pos(pA.capitalCirculante);
    const npv = f => vpn(f, r);
    const flujoCon = Y => {
      const f = rA.flujos.proyecto.slice();
      if (Y >= H) return f;
      for (let t = Y + 1; t <= H; t++) f[t] = 0;
      f[Y] += valorA(Y) + wcA;
      // la parte terminal de A (venta final y capital circulante) ya no ocurre: solo se conserva hasta el año Y
      const rB = calcular(Object.assign({}, pB, { horizonte: H - Y }));
      if (!rB.ok) return null;
      rB.flujos.proyecto.forEach((c, k) => { f[Y + k] += c; });
      return f;
    };
    const keep = rA.flujos.proyecto;
    const vanKeep = npv(keep);
    const filas = [];
    for (let Y = 0; Y < H; Y++) {
      const f = flujoCon(Y);
      if (!f) continue;
      const v = npv(f);
      filas.push({ Y, van: v, delta: v - vanKeep });
    }
    const mejor = filas.slice().sort((a, b) => b.delta - a.delta)[0];
    const f0 = flujoCon(0);
    const inc = f0 ? f0.map((c, t) => c - keep[t]) : [];
    const rB = calcular(Object.assign({}, pB, { horizonte: H }));
    const ahorro = [];
    if (rB.ok) { let acc = 0; rA.anios.forEach((a, i) => { acc += a.opex - rB.anios[i].opex; ahorro.push(acc); }); }
    return {
      ok: true, H, vanKeep, filas,
      mejorY: mejor && mejor.delta > 0 ? mejor.Y : null,
      incremental: { flujos: inc, van: npv(inc), tir: tir(inc).valor, payback: payback(inc, 0) },
      ahorroAcumulado: ahorro
    };
  }

  // Compra (contado, préstamo, leasing) frente a renting/alquiler bajo las mismas condiciones de trabajo.
  // Se compara con los flujos del ACCIONISTA (incluyen entrada, cuotas, intereses e impuestos), porque el flujo del proyecto no distingue la financiación.
  const OPC_FIN = ['contado', 'prestamo', 'leasing', 'renting'];
  function compararFinanciacion(p, opc) {
    const o = Object.assign({ opciones: OPC_FIN }, opc || {});
    const base = Object.assign({}, p);
    const filas = [];
    o.opciones.forEach(tipo => {
      if (tipo === 'renting' && !(pos(base.rentaAnual) > 0)) { filas.push({ tipo, ok: false, sinCuota: true, errores: ['Falta la cuota anual de renting/alquiler'] }); return; }
      const r = calcular(Object.assign({}, base, { financiacion: tipo }));
      if (!r.ok) { filas.push({ tipo, ok: false, errores: r.errores }); return; }
      const I = r.indicadores, f = r.financiacion;
      const cuotas = r.anios.map(a => (f.propiedad ? a.cuota : f.rentaAnual));
      filas.push({
        tipo, ok: true, r,
        desembolsoInicial: f.entrada + pos(base.capitalCirculante),
        pagoAnual1: cuotas[0],
        pagosTotales: cuotas.reduce((s, x) => s + x, 0) + (f.propiedad ? f.entrada : 0),
        costeFinanciero: I.costeFinanciero,
        valorFinal: f.venta,
        opexAnio1: r.anios[0].opex,
        ebitdaAnio1: I.ebitdaAnio1,
        tco: I.tco, tcoTon: I.tcoTon,
        van: I.vanAccionista, tir: I.tirAccionista, payback: I.paybackAccionista,
        acumulado: I.flujoAccionistaAcumulado,
        acumuladoFinal: I.flujoAccionistaAcumulado[I.flujoAccionistaAcumulado.length - 1]
      });
    });
    // Cuota anual de renting que iguala a cada forma de compra (por VAN del accionista y por TCO): lo que el cliente puede pagar como máximo.
    const equilibrio = [];
    const R = filas.find(f => f.tipo === 'renting');
    const prensting = Object.assign({}, base, { financiacion: 'renting', rentaAnual: pos(base.rentaAnual) > 0 ? base.rentaAnual : 1 });
    filas.filter(f => f.ok && f.tipo !== 'renting').forEach(f => {
      const tope = Math.max(10, f.r.inversion.total);
      const porVan = umbral(prensting, 'rentaAnual', { metrica: 'vanAcc', objetivo: f.van, lo: 1, hi: tope });
      const porTco = umbral(prensting, 'rentaAnual', { metrica: 'tco', objetivo: f.tco, lo: 1, hi: tope });
      equilibrio.push({ contra: f.tipo, porVan, porTco });
    });
    return { filas, equilibrio, tieneRenting: !!(R && R.ok) };
  }

  // Enfoque A (demanda fija) frente a enfoque B (potencial productivo).
  // p.tonAnuales = demanda base. Solo se contabilizan ingresos por la demanda adicional si se declara (adicional > 0).
  // «A plena capacidad» es un dato hipotético y no se suma al resultado B: no hay demanda justificada para esas toneladas.
  function enfoqueDemanda(p, adicional) {
    const base = pos(p.tonAnuales), add = pos(adicional);
    const rA = calcular(Object.assign({}, p, { tonAnuales: base }));
    if (!rA.ok) return { ok: false, errores: rA.errores };
    const rB = calcular(Object.assign({}, p, { tonAnuales: base + add }));
    const cap = rA.horas.cap;
    const tratA = rA.horas.trat, tratB = rB.horas.trat;
    const pleno = cap > base ? calcular(Object.assign({}, p, { tonAnuales: cap })) : rA;
    const conIng = pos(p.precioServicio) > 0;
    return {
      ok: true, rA, rB, pleno, cap, base, adicional: add,
      tratA, tratB,
      noAtendidaA: Math.max(0, base - tratA), noAtendidaB: Math.max(0, base + add - tratB),
      ociosaA: Math.max(0, cap - tratA), ociosaB: Math.max(0, cap - tratB),
      ocupacionA: cap > 0 ? tratA / cap : null, ocupacionB: cap > 0 ? tratB / cap : null,
      adicionalTratado: Math.max(0, tratB - tratA),
      ingresosAdicionales: rB.anios[0].ingresos - rA.anios[0].ingresos,
      vanA: rA.indicadores.van, vanB: rB.indicadores.van, deltaVan: rB.indicadores.van - rA.indicadores.van,
      vanPleno: pleno.ok ? pleno.indicadores.van : null,
      necesariaParaOcupar: Math.max(0, cap - base),
      conIngresos: conIng
    };
  }

  const API = { enfoqueDemanda, compararFinanciacion, sustitucion, horas, inversion, costesAnio1, cuadro, plan, vpn, tir, payback, validar, calcular, ESCENARIOS, aplicarEscenario, sensibilidad, umbral, curva, VARS_SENS };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.Motor = API;
})(typeof window !== 'undefined' ? window : globalThis);
