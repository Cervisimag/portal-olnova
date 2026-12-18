/* Informe profesional (vista previa + PDF por impresión) y exportación a Excel desde la sección de análisis económico.
   Usa window.EcoAPI (js/economia.js), window.Motor (js/motor.js) y window.ExcelOlnova (js/excel.js). */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const F = () => EcoAPI.fmt;
  const ETQ_FIN = { contado: 'Compra al contado', prestamo: 'Préstamo bancario', leasing: 'Leasing financiero', renting: 'Renting', operativo: 'Alquiler operativo', personalizada: 'Financiación personalizada' };

  const tabla = (cab, filas, cls) => `<div class="inf-tw"><table${cls ? ` class="${cls}"` : ''}><thead><tr>${cab.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${filas.map(f => `<tr>${f.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const nombre = m => (m && m.marca ? (m.modelo.toUpperCase().startsWith(m.marca.toUpperCase()) ? m.modelo : m.marca + ' ' + m.modelo) : '—');
  const num = (f, v) => (Number.isInteger(v) ? f.nf(v) : f.nf(v, 2));

  function reunir() {
    const c = EcoAPI.contexto();
    const rs = c.SEL.map(s => {
      const m = EcoAPI.porId(s.id) || {};
      const p = Motor.aplicarEscenario(EcoAPI.parametros(s), c.escenario);
      return { s, m, p, r: Motor.calcular(p) };
    });
    return { c, rs };
  }

  /* ---------- Conclusión: hechos, hipótesis y recomendaciones separados ---------- */
  function conclusion(c, rs) {
    const f = F();
    const ok = rs.filter(x => x.r.ok);
    const hechos = [], hip = [], rec = [];
    const noOk = rs.filter(x => !x.r.ok);
    ok.forEach(x => {
      const I = x.r.indicadores;
      hechos.push(`${nombre(x.m)}: coste operativo ${f.eur2(I.opexPorTonelada)}/t, TCO ${f.eur2(I.tcoTon)}/t, VAN ${f.eur(I.van)}, payback ${f.anios(I.payback)}.`);
      if (x.r.horas.insuficiente) hechos.push(`${nombre(x.m)} no alcanza la demanda anual: trata ${f.nf(x.r.horas.trat)} t de ${f.nf(x.p.tonAnuales)} t. Cubrirla requeriría ${f.nf(x.r.horas.hNec)} h/año frente a ${f.nf(x.r.horas.hp)} h productivas disponibles.`);
    });
    noOk.forEach(x => hechos.push(`${nombre(x.m)}: no se puede calcular. ${x.r.errores.join('; ')}.`));
    if (ok.length > 1) {
      const menorTco = ok.filter(x => x.r.indicadores.tcoTon != null).sort((a, b) => a.r.indicadores.tcoTon - b.r.indicadores.tcoTon)[0];
      const mayorVan = ok.slice().sort((a, b) => b.r.indicadores.van - a.r.indicadores.van)[0];
      if (menorTco) hechos.push(`Menor TCO por tonelada: ${nombre(menorTco.m)} (${f.eur2(menorTco.r.indicadores.tcoTon)}/t).`);
      if (mayorVan) hechos.push(`Mayor VAN: ${nombre(mayorVan.m)} (${f.eur(mayorVan.r.indicadores.van)}).`);
      if (menorTco && mayorVan && menorTco !== mayorVan) rec.push('El equipo de menor coste por tonelada no coincide con el de mayor VAN: la decisión depende de si se prioriza el coste unitario o el retorno total de la inversión.');
    }
    const p0 = ok[0] ? ok[0].p : null;
    hip.push(`Escenario aplicado: ${EcoAPI.ETQ_ESC[c.escenario]} (editable; no es una previsión garantizada).`);
    const hipotesis = c.CAMPOS.filter(k => c.SHARED[k.k] && c.SHARED[k.k].src === 'hipótesis' && ['horasDia', 'diasAnio', 'disponibilidad', 'utilizacion', 'tonAnuales', 'tasaDescuento', 'impuesto', 'horizonte', 'mantPct', 'ivaPct', 'ivaRecuperablePct'].includes(k.k));
    hipotesis.forEach(k => hip.push(`${k.label}: ${c.SHARED[k.k].v == null ? '—' : num(f, c.SHARED[k.k].v)} ${k.unit || ''} (hipótesis)`));
    if (p0 && !(p0.precioServicio > 0)) rec.push('No se ha indicado precio de venta del servicio: los ingresos y el retorno no son representativos. Confirmarlo con el cliente.');
    rec.push('Confirmar con el cliente las toneladas anuales, las horas reales de trabajo y el tipo de material antes de dar la cifra por válida.');
    rec.push('Valorar junto al indicador económico la disponibilidad, el servicio posventa, la adecuación al material y el riesgo de indisponibilidad: la mejor cifra no implica por sí sola la mejor decisión.');
    if (p0 && !p0.seguroActivo) rec.push('Los seguros no están incluidos en el OPEX: añadirlos para un coste completo.');
    return { hechos, hip, rec };
  }

  /* ---------- Apartados ---------- */
  function apartados(modo, datos) {
    const { c, rs } = reunir();
    const f = F();
    const ok = rs.filter(x => x.r.ok);
    const principal = rs[0];
    const completo = modo === 'completo';
    const col = fn => rs.map(x => (x.r.ok ? fn(x.r, x) : '<em>Faltan datos</em>'));
    const filaM = (etq, fn) => [etq].concat(col(fn));
    const cabM = ['Concepto'].concat(rs.map(x => esc(nombre(x.m))));
    const A = [];
    const dem = principal.p;

    A.push({ k: 'datos', t: 'Datos del cliente y proyecto', h: tabla(['Campo', 'Valor'], [
      ['Cliente', esc(datos.cliente || '—')], ['Proyecto', esc(datos.proyecto || '—')], ['Preparado por', esc(datos.autor || '—')],
      ['Fecha', new Date().toLocaleDateString('es-ES')], ['Escenario', EcoAPI.ETQ_ESC[c.escenario]], ['Tipo de informe', completo ? 'Financiero completo' : 'Comercial simplificado']]) });

    A.push({ k: 'material', t: 'Material y volumen de trabajo', h: tabla(['Parámetro', 'Valor'], [
      ['Material', esc(dem.material)], ['Toneladas anuales disponibles (demanda base)', f.nf(c.SHARED.tonAnuales.v) + ' t'],
      ['Enfoque de demanda', c.SHARED.enfoque.v === 'B' ? 'B · Potencial productivo: se suman ' + f.nf(c.SHARED.demandaAdicional.v || 0) + ' t/año de demanda adicional' + (String(c.SHARED.justificacionDemanda.v || '').trim() ? ' (justificación: ' + esc(c.SHARED.justificacionDemanda.v) + ')' : ' (SIN JUSTIFICAR)') : 'A · Demanda fija: todas las máquinas procesan la misma demanda'], ['Horas de trabajo al día', f.nf(dem.horasDia)],
      ['Días de trabajo al año', f.nf(dem.diasAnio)], ['Disponibilidad mecánica', f.nf(dem.disponibilidad, 1) + ' %'], ['Utilización efectiva', f.nf(dem.utilizacion, 1) + ' %'],
      ['Horizonte de análisis', f.nf(dem.horizonte) + ' años'], ['Forma de adquisición', ETQ_FIN[dem.financiacion] || dem.financiacion]]) });

    A.push({ k: 'equipos', t: 'Equipos comparados', h: tabla(['Equipo', 'Origen', 'Energía', 'Estado de los datos'], rs.map(x => [
      esc(nombre(x.m)), x.m.origen === 'olnova' ? 'OLNOVA' : 'Competencia', x.m.energia === 'electrico' ? 'Eléctrica' : 'Diésel',
      x.r.ok ? 'Calculable' + (x.m.parcial ? ' (datos técnicos parciales)' : '') : 'Faltan datos: ' + esc(x.r.errores.join('; '))])) });

    if (completo) {
      const camposTxt = c.CAMPOS.filter(k => k.k !== 'material' && k.k !== 'seguroActivo').map(k => {
        const v = dem[k.k];
        return [esc(k.label), v == null ? '—' : (typeof v === 'number' ? num(f, v) : esc(v)), esc(k.unit || ''), esc(c.SHARED[k.k] ? c.SHARED[k.k].src : '')];
      });
      A.push({ k: 'hip', t: 'Hipótesis de cálculo', h: `<p class="inf-n">Cada valor indica su origen. Las hipótesis son valores de partida editables y no especificaciones garantizadas.</p>` + tabla(['Concepto', 'Valor', 'Unidad', 'Origen'], camposTxt) });
    }

    A.push({ k: 'tec', t: 'Comparativa técnica', h: tabla(cabM, [
      filaM('Potencia', (r, x) => x.m.potencia == null ? '—' : f.nf(x.m.potencia) + ' kW'),
      filaM('Peso operativo', (r, x) => x.m.peso == null ? '—' : f.nf(x.m.peso) + ' kg'),
      filaM('Capacidad de tolva', (r, x) => x.m.tolva == null ? '—' : f.nf(x.m.tolva, 2) + ' m³'),
      filaM('Producción efectiva', (r, x) => f.nf(x.p.tphEfectivo) + ' t/h'),
      filaM('Consumo', (r, x) => x.p.energia === 'electrico' ? f.nf(x.p.consumoKwh) + ' kWh/h' : f.nf(x.p.consumoLh) + ' l/h')]) });

    A.push({ k: 'oper', t: 'Comparativa operativa', h: tabla(cabM, [
      filaM('Horas programadas', r => f.nf(r.horas.hs) + ' h'), filaM('Horas disponibles', r => f.nf(r.horas.ha) + ' h'),
      filaM('Horas productivas (capacidad)', r => f.nf(r.horas.hp) + ' h'), filaM('Horas operadas (demanda)', r => f.nf(r.horas.hUso) + ' h'),
      filaM('Capacidad anual', r => f.nf(r.horas.cap) + ' t'), filaM('Toneladas tratadas', r => f.nf(r.horas.trat) + ' t'),
      filaM('Capacidad frente a demanda', r => r.horas.insuficiente ? 'No alcanza' : 'Suficiente')]) });

    const mantAnual = r => r.opex.lineas.filter(l => /^Mantenimiento|^Contrato/.test(l.concepto)).reduce((s, l) => s + l.importe, 0);
    let econ = tabla(cabM, [
      filaM('Inversión total', r => f.eur(r.inversion.total)), filaM('OPEX anual (año 1)', r => f.eur(r.opex.total)),
      filaM('  de ello variable', r => f.eur(r.opex.variable)), filaM('  de ello fijo', r => f.eur(r.opex.fijo)),
      filaM('Mantenimiento anual', r => f.eur(mantAnual(r))), filaM('Coste energético por tonelada', r => f.eur2(r.indicadores.energiaPorTonelada) + '/t'),
      filaM('OPEX por hora programada', r => f.eur2(r.indicadores.opexPorHoraProgramada)), filaM('OPEX por hora operada', r => f.eur2(r.indicadores.opexPorHoraOperada)),
      filaM('OPEX por tonelada', r => f.eur2(r.indicadores.opexPorTonelada) + '/t'), filaM('TCO por tonelada', r => f.eur2(r.indicadores.tcoTon) + '/t')]);
    if (completo && principal.r.ok) {
      econ += `<p class="inf-n"><strong>Desglose del OPEX del año 1 · ${esc(nombre(principal.m))}</strong></p>` +
        tabla(['Concepto', 'Grupo', 'Importe'], principal.r.opex.lineas.filter(l => l.importe > 0).map(l => [esc(l.concepto), l.grupo === 'fijo' ? 'Fijo' : 'Variable', f.eur(l.importe)]));
    }
    A.push({ k: 'econ', t: 'Comparativa económica', h: econ });

    if (completo) {
      let h8 = tabla(cabM, [
        filaM('EBITDA año 1', r => f.eur(r.indicadores.ebitdaAnio1)), filaM('Margen EBITDA', r => f.porc(r.indicadores.margenEbitda)),
        filaM('EBIT medio anual', r => f.eur(r.indicadores.ebitMedio)), filaM('Beneficio neto medio anual', r => f.eur(r.indicadores.beneficioNetoMedio)),
        filaM('Punto de equilibrio operativo', r => r.indicadores.puntoEquilibrio == null ? '—' : f.nf(r.indicadores.puntoEquilibrio) + ' t/año')]);
      if (principal.r.ok) {
        h8 += `<p class="inf-n"><strong>Evolución anual · ${esc(nombre(principal.m))}</strong> (EBITDA = ingresos − OPEX, sin amortización, intereses ni impuestos)</p>` +
          tabla(['Año', 'Ingresos', 'OPEX', 'EBITDA', 'Amortización', 'Gasto financiero', 'Beneficio neto', 'Flujo proyecto'], principal.r.anios.map(a => [a.t, f.eur(a.ingresos), f.eur(a.opex), f.eur(a.ebitda), f.eur(a.dep), f.eur(a.intereses + a.comisiones), f.eur(a.bn), f.eur(a.flujoProyecto)]));
      }
      A.push({ k: 'ebitda', t: 'Análisis EBITDA', h: h8 });
    }

    A.push({ k: 'ind', t: 'ROI, VAN, TIR y payback', h: tabla(cabM, [
      filaM('VAN', r => f.eur(r.indicadores.van)), filaM('TIR del proyecto', r => r.indicadores.tir == null ? 'Sin solución' : f.porc(r.indicadores.tir)),
      filaM('ROI contable', r => f.porc(r.indicadores.roi)), filaM('Payback simple', r => f.anios(r.indicadores.payback)),
      filaM('Payback descontado', r => f.anios(r.indicadores.paybackDescontado))].concat(completo ? [filaM('ROIC', r => f.porc(r.indicadores.roic)), filaM('TIR del accionista', r => r.indicadores.tirAccionista == null ? 'Sin solución' : f.porc(r.indicadores.tirAccionista))] : [])) +
      `<p class="inf-n">Definiciones: <strong>ROI</strong> = beneficio neto medio anual / inversión inicial. <strong>VAN</strong> = valor actual de los flujos del proyecto a la tasa de descuento indicada (${f.nf(dem.tasaDescuento, 1)} %). <strong>TIR</strong> = tasa que anula el VAN; si no existe o hay varias soluciones se prioriza el VAN. <strong>Payback</strong> = años hasta recuperar la inversión.</p>` });

    if (completo) {
      A.push({ k: 'tco', t: 'Coste total de propiedad (TCO)', h: tabla(cabM, [
        filaM('Inversión (en propiedad)', r => f.eur(r.financiacion.propiedad ? r.inversion.total : 0)),
        filaM('OPEX acumulado del horizonte', r => f.eur(r.anios.reduce((s, a) => s + a.opex, 0))),
        filaM('Gastos financieros', r => f.eur(r.anios.reduce((s, a) => s + a.intereses + a.comisiones, 0))),
        filaM('Valor residual', r => '−' + f.eur(r.financiacion.venta)),
        filaM('TCO total', r => f.eur(r.indicadores.tco)), filaM('TCO por tonelada', r => f.eur2(r.indicadores.tcoTon) + '/t')]) });

      const ESTADOS = { nueva: 'Nueva', usada: 'Usada', existente: 'Existente' };
      const TIPO_EV = { sustitucion: 'Sustitución mayor', reparacion: 'Reparación extraordinaria', parada: 'Parada programada' };
      let hv = tabla(cabM, [
        filaM('Estado', (r, x) => ESTADOS[x.s.estado] || 'Nueva'),
        filaM('Envejecimiento del mantenimiento', (r, x) => f.nf(x.p.envejecimientoMant, 1) + ' % anual'),
        filaM('Pérdida anual de valor de mercado', (r, x) => (x.p.depMercadoPct > 0 ? f.nf(x.p.depMercadoPct, 1) + ' %' : 'No aplicada (residual fijo)')),
        filaM('Variación del precio de la energía', (r, x) => (typeof x.p.variacionEnergia === 'number' ? f.nf(x.p.variacionEnergia, 1) + ' % anual' : 'Igual a la inflación')),
        filaM('Costes extraordinarios del horizonte', r => f.eur(r.anios.reduce((s, a) => s + a.extra, 0)))]);
      const evFilas = rs.flatMap(x => (x.s.eventos || []).filter(e => e && e.anio > 0).map(e => [esc(nombre(x.m)), 'Año ' + e.anio, TIPO_EV[e.tipo] || esc(e.tipo), e.importe ? f.eur(e.importe) : '—', e.dias ? f.nf(e.dias) + ' días' : '—']));
      if (evFilas.length) hv += '<p class="inf-n"><strong>Eventos planificados</strong></p>' + tabla(['Equipo', 'Cuándo', 'Tipo', 'Importe', 'Parada'], evFilas);
      const ia = rs.findIndex(x => x.s.estado === 'existente'), ib = rs.findIndex((x, i) => i !== ia && x.s.estado !== 'existente');
      if (ia >= 0 && ib >= 0) {
        const su = Motor.sustitucion(rs[ia].p, rs[ib].p);
        if (su.ok) {
          const veredicto = su.mejorY == null ? 'No compensa sustituir dentro del horizonte: mantener la actual da mejor VAN.' : (su.mejorY === 0 ? 'Compensa sustituir ahora.' : 'El mejor momento para sustituir es el año ' + su.mejorY + '.');
          hv += `<p class="inf-n"><strong>Sustitución de ${esc(nombre(rs[ia].m))} por ${esc(nombre(rs[ib].m))}</strong> (análisis incremental; el precio de compra histórico es un coste hundido).</p>` +
            `<p>${veredicto} VAN de mantener: ${f.eur(su.vanKeep)}; VAN incremental de sustituir hoy: ${f.eur(su.incremental.van)}; TIR incremental: ${su.incremental.tir == null ? 'sin solución' : f.porc(su.incremental.tir)}; payback incremental: ${f.anios(su.incremental.payback)}.</p>` +
            tabla(['Año de sustitución', 'VAN del plan', 'Diferencia frente a mantener'], su.filas.map(q => [q.Y === 0 ? 'Hoy' : 'Año ' + q.Y, f.eur(q.van), f.eur(q.delta)]));
        }
      }
      A.push({ k: 'vida', t: 'Ciclo de vida', h: hv });

      // Enfoque de demanda A / B
      const base0 = +c.SHARED.tonAnuales.v || 0, add0 = Math.max(0, +c.SHARED.demandaAdicional.v || 0);
      const enf = rs.map(x => {
        const pb = Motor.aplicarEscenario(Object.assign({}, EcoAPI.parametros(x.s), { tonAnuales: base0 }), c.escenario);
        const pt = Motor.aplicarEscenario(Object.assign({}, EcoAPI.parametros(x.s), { tonAnuales: base0 + add0 }), c.escenario);
        return { x, e: Motor.enfoqueDemanda(pb, Math.max(0, pt.tonAnuales - pb.tonAnuales)) };
      });
      const enfOk = enf.filter(q => q.e.ok);
      if (enfOk.length) {
        const justificada = String(c.SHARED.justificacionDemanda.v || '').trim();
        const cabE = ['Concepto'].concat(enf.map(q => esc(nombre(q.x.m))));
        const fE = (l, fn) => [l].concat(enf.map(q => (q.e.ok ? fn(q.e) : 'Faltan datos')));
        const conIng = enfOk.some(q => q.e.conIngresos);
        let he = `<p class="inf-n">A: todas las máquinas procesan la misma demanda base (${f.nf(base0)} t/año), si tienen capacidad. B: cada máquina puede tratar hasta su capacidad, pero solo se contabilizan ingresos por la demanda adicional declarada y justificada; no se asignan ingresos ficticios por poder triturar más. Enfoque aplicado al resto del informe: <strong>${c.SHARED.enfoque.v === 'B' ? 'B (potencial productivo)' : 'A (demanda fija)'}</strong>.</p>`;
        if (add0 > 0) he += `<p>Demanda adicional declarada: ${f.nf(add0)} t/año. ${justificada ? 'Justificación: ' + esc(justificada) + '.' : '<strong>SIN JUSTIFICAR: no debe presentarse como ingreso al cliente.</strong>'}</p>`;
        else he += '<p>No se ha declarado demanda adicional: el enfoque B coincide con el A.</p>';
        he += tabla(cabE, [
          fE('Capacidad efectiva anual', e => f.nf(e.cap) + ' t'),
          fE('Toneladas tratadas · A', e => f.nf(e.tratA) + ' t'), fE('Toneladas tratadas · B', e => f.nf(e.tratB) + ' t'),
          fE('Ocupación · A / B', e => f.porc(e.ocupacionA) + ' / ' + f.porc(e.ocupacionB)),
          fE('Capacidad ociosa · B', e => f.nf(e.ociosaB) + ' t'), fE('Demanda no atendida · B', e => f.nf(e.noAtendidaB) + ' t'),
          fE('Ingresos adicionales, año 1', e => f.eur(e.ingresosAdicionales))
        ].concat(conIng ? [fE('VAN · A', e => f.eur(e.vanA)), fE('VAN · B', e => f.eur(e.vanB)), fE('Diferencia de VAN (B − A)', e => f.eur(e.deltaVan)),
          fE('VAN a plena capacidad (hipotético, no contabilizado)', e => f.eur(e.vanPleno))] : []));
        he += '<p class="inf-n">«Plena capacidad» es un techo teórico si existiera demanda para ocupar la máquina: no es una previsión ni se incluye en el resultado B.</p>';
        A.push({ k: 'enfoque', t: 'Enfoque de demanda: fija o potencial productivo', h: he });
      }

      // Comprar o alquilar (máquina principal)
      const pr0 = rs[0];
      if (pr0 && pr0.s.estado !== 'existente') {
        const cmp = Motor.compararFinanciacion(pr0.p);
        const okc = cmp.filas.filter(q => q.ok);
        if (okc.length) {
          const ETQ4 = { contado: 'Compra al contado', prestamo: 'Préstamo', leasing: 'Leasing', renting: 'Renting / alquiler' };
          const conIngC = pr0.p.precioServicio > 0;
          const mejorC = conIngC ? okc.slice().sort((a, b) => b.van - a.van)[0] : okc.slice().sort((a, b) => a.tco - b.tco)[0];
          let hc = `<p class="inf-n">Mismas condiciones de trabajo para ${esc(nombre(pr0.m))}. Se comparan los flujos del accionista (entrada, cuotas, intereses e impuestos). Importes sin IVA.</p>`;
          if (!cmp.tieneRenting) hc += '<p><strong>No se ha indicado la cuota anual de renting o alquiler:</strong> no se compara y se calcula la cuota máxima que lo igualaría.</p>';
          else hc += `<p>${conIngC ? 'Por VAN del accionista resulta mejor' : 'Por menor TCO resulta mejor'}: <strong>${ETQ4[mejorC.tipo]}</strong>.</p>`;
          hc += tabla(['Concepto'].concat(okc.map(q => ETQ4[q.tipo])), [
            ['Desembolso inicial'].concat(okc.map(q => f.eur(q.desembolsoInicial))), ['Pago anual (año 1)'].concat(okc.map(q => f.eur(q.pagoAnual1))),
            ['Pagos totales en el horizonte'].concat(okc.map(q => f.eur(q.pagosTotales))), ['Coste financiero total'].concat(okc.map(q => f.eur(q.costeFinanciero))),
            ['TCO'].concat(okc.map(q => f.eur(q.tco))), ['TCO por tonelada'].concat(okc.map(q => f.eur2(q.tcoTon) + '/t')),
            ['EBITDA año 1'].concat(okc.map(q => f.eur(q.ebitdaAnio1)))
          ].concat(conIngC ? [['VAN del accionista'].concat(okc.map(q => f.eur(q.van))),
            ['TIR del accionista'].concat(okc.map(q => (q.desembolsoInicial <= 0 ? 'Sin inversión inicial' : q.tir == null ? 'Sin solución' : f.porc(q.tir)))),
            ['Payback'].concat(okc.map(q => (q.desembolsoInicial <= 0 ? 'Sin inversión inicial' : f.anios(q.payback))))] : [])
          .concat([['Flujo acumulado final'].concat(okc.map(q => f.eur(q.acumuladoFinal)))]));
          if (cmp.equilibrio.length) hc += '<p class="inf-n"><strong>Cuota anual de renting que iguala a la compra</strong></p>' + tabla(['Comparación', 'Iguala el VAN', 'Iguala el TCO'],
            cmp.equilibrio.map(e => ['Frente a ' + ETQ4[e.contra].toLowerCase(), e.porVan == null ? 'Sin cuota en el rango' : f.eur(e.porVan) + '/año', e.porTco == null ? '—' : f.eur(e.porTco) + '/año']));
          hc += '<p class="inf-n">En renting la cuota es gasto operativo, sin valor residual ni inversión; en leasing se paga la opción de compra y no se valora la venta posterior de la máquina; el tratamiento contable real depende del contrato. Compare también liquidez, mantenimiento incluido y condiciones de fin de contrato.</p>';
          A.push({ k: 'comprar', t: 'Comprar o alquilar', h: hc });
        }
      }

      const esc3 = ['conservador', 'base', 'optimista'];
      let h11 = tabla(['Equipo', 'Métrica'].concat(esc3.map(e => EcoAPI.ETQ_ESC[e])), ok.flatMap(x => {
        const rr = esc3.map(e => Motor.calcular(Motor.aplicarEscenario(EcoAPI.parametros(x.s), e)));
        return [[esc(nombre(x.m)), 'VAN'].concat(rr.map(r => r.ok ? f.eur(r.indicadores.van) : '—')), ['', 'TCO por tonelada'].concat(rr.map(r => r.ok ? f.eur2(r.indicadores.tcoTon) + '/t' : '—'))];
      }));
      if (principal.r.ok) {
        const sens = Motor.sensibilidad(principal.p, { variacion: 0.1, metrica: 'van' });
        if (sens.ok) h11 += `<p class="inf-n"><strong>Sensibilidad del VAN (±10 %) · ${esc(nombre(principal.m))}</strong>. Caso base: ${f.eur(sens.base)}.</p>` +
          tabla(['Variable', '−10 %', '+10 %'], sens.filas.slice(0, 8).map(s => [esc(s.label), f.eur(s.bajo), f.eur(s.alto)]));
        const tMin = Motor.umbral(principal.p, 'tonAnuales', { lo: 1, hi: Math.max(2, principal.r.horas.cap) });
        const sMin = Motor.umbral(principal.p, 'precioServicio', { lo: 0.01, hi: Math.max(100, principal.p.precioServicio * 10) });
        h11 += `<p class="inf-n">Umbrales (VAN = 0): toneladas mínimas <strong>${tMin == null ? 'sin solución razonable' : f.nf(tMin) + ' t/año'}</strong> · precio mínimo del servicio <strong>${sMin == null ? 'sin solución razonable' : f.eur2(sMin) + '/t'}</strong>.</p>`;
      }
      A.push({ k: 'esc', t: 'Escenarios y sensibilidad', h: h11 });
    }

    const avisos = [...new Set(ok.flatMap(x => x.r.avisos))];
    const ivaR = (rs.find(x => x.r.ok) || {}).r;
    const ivaNota = !ivaR || !ivaR.iva || !(ivaR.iva.pct > 0)
      ? 'Los importes se entienden sin IVA; el IVA no se ha modelado (tipo 0 %).'
      : (ivaR.iva.noRecuperableTasa > 0
        ? `Los importes de entrada son sin IVA. Con un IVA del ${f.nf(ivaR.iva.pct * 100, 1)} % y un ${f.nf(ivaR.iva.recuperable * 100, 1)} % recuperable, la parte no recuperable se trata como coste (inversión y gastos sujetos); mano de obra, seguros y personal fijo se consideran exentos. El IVA repercutido de las ventas se traslada al cliente.`
        : `Los importes de entrada son sin IVA. El IVA (${f.nf(ivaR.iva.pct * 100, 1)} %) se considera totalmente recuperable: no es un coste, solo exige adelantar caja (${f.eur(ivaR.iva.necesidadCaja)} con ${f.nf(ivaR.iva.desfaseMeses)} meses de desfase, fuera del VAN).`);
    A.push({ k: 'riesgos', t: 'Riesgos y limitaciones', h: `<ul>
      <li>Los resultados son orientativos y dependen de las hipótesis indicadas; no son una previsión garantizada.</li>
      <li>Los precios, consumos y producciones de referencia de OLNOVA son valores comerciales iniciales, no especificaciones garantizadas; los de la competencia solo aparecen si se han introducido a mano.</li>
      <li>${ivaNota}</li>
      <li>No se modelan ayudas, subvenciones ni amortizaciones aceleradas.</li>
      <li>El tratamiento contable del renting puede variar según el contrato; aquí la cuota se trata como gasto operativo.</li>
      <li>La producción depende del material, su granulometría, humedad e impropios, y de las condiciones de alimentación.</li>
      ${avisos.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` });

    const co = conclusion(c, rs);
    const lista = xs => `<ul>${xs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    A.push({ k: 'concl', t: 'Conclusión comercial', h: `<h4>Hechos (calculados)</h4>${lista(co.hechos)}<h4>Hipótesis</h4>${lista(co.hip)}<h4>Recomendaciones</h4>${lista(co.rec)}` });

    const fuentes = [];
    rs.forEach(x => {
      fuentes.push(`${esc(nombre(x.m))}: datos técnicos de potencia, peso y tolva${x.m.fuente ? ` según <a href="${esc(x.m.fuente)}">${esc(x.m.fuente)}</a>` : ' (fuente no indicada en la base de datos)'}.`);
      fuentes.push(`${esc(nombre(x.m))}: precio ${esc(x.s.src.precio)}, consumo ${esc(x.s.src.consumo)}, producción ${esc(x.s.src.tph)}.`);
    });
    fuentes.push('Precios, consumos y producciones de OLNOVA: referencias comerciales de Cervisimag (valores iniciales editables).');
    A.push({ k: 'fuentes', t: 'Fuentes de los datos', h: `<ul>${fuentes.map(x => `<li>${x}</li>`).join('')}</ul>` });

    return A;
  }

  function documento(modo, datos) {
    const A = apartados(modo, datos);
    return `<div class="inf-cab"><div><span class="inf-marca">OLNOVA<span>.</span></span><h1>Informe de análisis económico y rentabilidad</h1><div class="inf-n">${modo === 'completo' ? 'Informe financiero completo' : 'Informe comercial simplificado'} · ${new Date().toLocaleDateString('es-ES')}</div></div><img src="img/logo_cervisimag.png" alt="Cervisimag"></div>` +
      A.map((a, i) => `<h2>${i + 1}. ${esc(a.t)}</h2>${a.h}`).join('') +
      `<p class="inf-pie">Documento generado con el portal OLNOVA de Cervisimag. Resultados orientativos; confirme siempre los datos con la ficha oficial del fabricante antes de tomar una decisión.</p>`;
  }

  /* ---------- Interfaz ---------- */
  function datosInforme() {
    const v = id => (document.getElementById(id) ? document.getElementById(id).value.trim() : '');
    return { cliente: v('inf-cliente'), proyecto: v('inf-proyecto'), autor: v('inf-autor'), modo: v('inf-tipo') || 'completo' };
  }

  function abrirInforme() {
    const d = datosInforme();
    let host = $('#informe');
    if (!host) { host = document.createElement('div'); host.id = 'informe'; document.body.appendChild(host); }
    host.innerHTML = `<div class="inf-bar"><button class="btn" data-inf="imprimir">Imprimir / Guardar como PDF</button><button class="del" data-inf="cerrar">Cerrar</button></div><div class="inf-doc">${documento(d.modo, d)}</div>`;
    host.classList.add('on');
    host.scrollTop = 0;
  }

  function imprimir() {
    const b = document.body;
    const fin = () => { b.classList.remove('imprimiendo'); window.removeEventListener('afterprint', fin); };
    b.classList.add('imprimiendo');
    window.addEventListener('afterprint', fin);
    window.print();
  }

  function exportarExcel() {
    const c = EcoAPI.contexto();
    const sel = c.SEL[0], maq = EcoAPI.porId(sel.id) || {};
    const r = EcoAPI.resultadoDe(sel);
    if (!r.ok) { alert('Faltan datos para exportar:\n- ' + r.errores.join('\n- ')); return; }
    const d = datosInforme();
    const p = Motor.aplicarEscenario(EcoAPI.parametros(sel), c.escenario);
    const eventos = (sel.eventos || []).filter(e => e && e.anio > 0);
    if (eventos.length > 8) alert('El Excel admite hasta 8 eventos por máquina: se exportan los 8 primeros y los resultados de la hoja pueden diferir del portal.');
    const comparativa = c.SEL.map(s => ({ nombre: nombre(EcoAPI.porId(s.id)), r: EcoAPI.resultadoDe(s) }));
    const base0 = +c.SHARED.tonAnuales.v || 0, add0 = Math.max(0, +c.SHARED.demandaAdicional.v || 0);
    const enfoques = c.SEL.map(s2 => {
      const pb = Motor.aplicarEscenario(Object.assign({}, EcoAPI.parametros(s2), { tonAnuales: base0 }), c.escenario);
      const pt = Motor.aplicarEscenario(Object.assign({}, EcoAPI.parametros(s2), { tonAnuales: base0 + add0 }), c.escenario);
      return { nombre: nombre(EcoAPI.porId(s2.id)), e: Motor.enfoqueDemanda(pb, Math.max(0, pt.tonAnuales - pb.tonAnuales)) };
    });
    const compra = sel.estado === 'existente' ? null : Motor.compararFinanciacion(p);
    const limpio = (maq.modelo || 'modelo').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
    ExcelOlnova.exportar({ p, sel, maq, r, escenario: EcoAPI.ETQ_ESC[c.escenario], campos: c.CAMPOS, shared: c.SHARED, comparativa, enfoques, compra, cliente: d.cliente, proyecto: d.proyecto, eventos,
      nombreArchivo: 'analisis-economico-' + limpio + '.xlsx' });
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-inf]');
      if (!b) return;
      const a = b.dataset.inf;
      if (a === 'pdf') abrirInforme();
      if (a === 'cerrar') $('#informe').classList.remove('on');
      if (a === 'imprimir') imprimir();
      if (a === 'xlsx') exportarExcel();
    });
  });
})();
