/* Exportación a Excel (.xlsx) con fórmulas vivas, sin librerías externas.
   Hojas: Resumen, Hipotesis (datos editables), Calculo, Proyeccion y Comparador (valores).
   Las fórmulas reproducen el motor de js/motor.js; Excel recalcula al abrir. */
(function (root) {
  'use strict';

  /* ---------- Utilidades de libro ---------- */
  const colL = n => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const xesc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const S = { normal: 0, negrita: 1, cab: 2, entrada: 3, dec2: 4, ent0: 5, titulo: 6, pct: 7, texto: 8 };

  function Hoja(nombre, anchos) {
    this.nombre = nombre; this.anchos = anchos || []; this.filas = new Map(); this.validaciones = [];
  }
  Hoja.prototype.set = function (r, c, cel) {            // r, c base 0
    if (!this.filas.has(r)) this.filas.set(r, new Map());
    this.filas.get(r).set(c, cel);
  };
  Hoja.prototype.texto = function (r, c, t, s) { this.set(r, c, { t: String(t), s: s || 0 }); };
  Hoja.prototype.num = function (r, c, v, s) { this.set(r, c, { n: v, s: s || 0 }); };
  Hoja.prototype.form = function (r, c, f, s) { this.set(r, c, { f: f.replace(/^=/, ''), s: s || 0 }); };
  Hoja.prototype.xml = function () {
    let x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
    if (this.anchos.length) x += '<cols>' + this.anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>';
    x += '<sheetData>';
    [...this.filas.keys()].sort((a, b) => a - b).forEach(r => {
      x += `<row r="${r + 1}">`;
      const fila = this.filas.get(r);
      [...fila.keys()].sort((a, b) => a - b).forEach(c => {
        const cel = fila.get(c), ref = colL(c) + (r + 1), st = cel.s ? ` s="${cel.s}"` : '';
        if (cel.f != null) x += `<c r="${ref}"${st}><f>${xesc(cel.f)}</f></c>`;
        else if (cel.n != null) x += `<c r="${ref}"${st}><v>${cel.n}</v></c>`;
        else if (cel.b) x += `<c r="${ref}"${st}/>`;
        else x += `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${xesc(cel.t)}</t></is></c>`;
      });
      x += '</row>';
    });
    x += '</sheetData>';
    if (this.validaciones.length) {
      x += `<dataValidations count="${this.validaciones.length}">` + this.validaciones.map(v =>
        `<dataValidation type="list" allowBlank="0" showErrorMessage="1" sqref="${v.ref}"><formula1>"${v.lista}"</formula1></dataValidation>`).join('') + '</dataValidations>';
    }
    return x + '</worksheet>';
  };

  /* ---------- Zip sin compresión ---------- */
  const TABLA = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = TABLA[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };

  function zip(archivos) {
    const enc = new TextEncoder(), partes = [], central = [];
    let desplaz = 0;
    archivos.forEach(a => {
      const nombre = enc.encode(a.nombre), datos = enc.encode(a.datos), crc = crc32(datos);
      const loc = new DataView(new ArrayBuffer(30));
      loc.setUint32(0, 0x04034b50, true); loc.setUint16(4, 20, true); loc.setUint16(6, 0x0800, true); loc.setUint16(8, 0, true);
      loc.setUint16(10, 0, true); loc.setUint16(12, 0x21, true); loc.setUint32(14, crc, true);
      loc.setUint32(18, datos.length, true); loc.setUint32(22, datos.length, true); loc.setUint16(26, nombre.length, true); loc.setUint16(28, 0, true);
      partes.push(new Uint8Array(loc.buffer), nombre, datos);
      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
      cd.setUint16(10, 0, true); cd.setUint16(12, 0, true); cd.setUint16(14, 0x21, true); cd.setUint32(16, crc, true);
      cd.setUint32(20, datos.length, true); cd.setUint32(24, datos.length, true); cd.setUint16(28, nombre.length, true);
      cd.setUint32(42, desplaz, true);
      central.push(new Uint8Array(cd.buffer), nombre);
      desplaz += 30 + nombre.length + datos.length;
    });
    const tamCentral = central.reduce((s, p) => s + p.length, 0);
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true);
    fin.setUint32(12, tamCentral, true); fin.setUint32(16, desplaz, true);
    return new Blob([...partes, ...central, new Uint8Array(fin.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  function libro(hojas) {
    const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const archivos = [
      { nombre: '[Content_Types].xml', datos: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + hojas.map((h, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>' },
      { nombre: '_rels/.rels', datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { nombre: 'xl/workbook.xml', datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${ns} xmlns:r="${rel}"><sheets>` + hojas.map((h, i) => `<sheet name="${h.nombre}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>' },
      { nombre: 'xl/_rels/workbook.xml.rels', datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` + hojas.map((h, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + `<Relationship Id="rId${hojas.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>` },
      { nombre: 'xl/styles.xml', datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet ${ns}><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0&quot; %&quot;"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="16"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFCE00"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF191919"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF999999"/></left><right style="thin"><color rgb="FF999999"/></right><top style="thin"><color rgb="FF999999"/></top><bottom style="thin"><color rgb="FF999999"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs>
</styleSheet>` }
    ];
    hojas.forEach((h, i) => archivos.push({ nombre: `xl/worksheets/sheet${i + 1}.xml`, datos: h.xml() }));
    return zip(archivos);
  }

  /* ---------- Construcción del modelo ---------- */
  // opciones: {p, sel, maq, r, escenario, comparativa:[{nombre, r}], cliente, proyecto}
  function construir(o) {
    const p = o.p;
    // ----- Hoja Hipotesis -----
    const H = new Hoja('Hipotesis', [48, 18, 22, 44, 16]);
    H.texto(0, 0, 'Hipótesis y datos de entrada (celdas amarillas editables)', S.titulo);
    H.texto(1, 0, `Máquina: ${o.maq.marca} ${o.maq.modelo} · Escenario exportado: ${o.escenario} (los valores ya incluyen su ajuste). Importes de entrada sin IVA (el IVA se modela con las celdas de IVA). Porcentajes en %.`, 0);
    ['Concepto', 'Valor', 'Unidad', 'Origen del dato'].forEach((t, i) => H.texto(3, i, t, S.cab));
    const dir = {};
    let fila = 4;
    const entrada = (key, etq, valor, unidad, origen) => {
      H.texto(fila, 0, etq);
      if (typeof valor === 'string') H.texto(fila, 1, valor, S.entrada);
      else if (valor == null && key === 'variacionEnergia') H.set(fila, 1, { b: true, s: S.entrada });   // en blanco = se aplica la inflación
      else H.num(fila, 1, valor == null ? 0 : valor, S.entrada);
      H.texto(fila, 2, unidad || ''); H.texto(fila, 3, origen || '');
      dir[key] = `Hipotesis!$B$${fila + 1}`;
      fila++;
    };
    const maqCampos = [
      ['precio', 'Precio de adquisición (lista)', p.precio, '€', o.sel.src.precio],
      ['tphEfectivo', 'Producción efectiva', p.tphEfectivo, 't/h', o.sel.src.tph],
      ['consumoLh', 'Consumo de combustible', p.consumoLh, 'l/h', o.sel.src.consumo],
      ['consumoKwh', 'Consumo eléctrico', p.consumoKwh, 'kWh/h', o.sel.src.consumo]
    ];
    maqCampos.forEach(c => entrada(...c));
    entrada('energia', 'Energía (diesel / electrico)', p.energia, '', 'Máquina seleccionada');
    o.campos.forEach(c => {
      if (c.k === 'material' || c.k === 'seguroActivo') return;
      const origen = o.shared[c.k] ? o.shared[c.k].src : '';
      let v = p[c.k];
      if (c.k === 'seguroPct' && !p.seguroActivo) v = 0;
      entrada(c.k, c.label, v, c.unit || '', origen);
    });
    H.texto(fila + 1, 0, 'Material de trabajo'); H.texto(fila + 1, 1, String(p.material), S.entrada); H.texto(fila + 1, 3, 'Solo informativo');
    const evBase = fila + 4;                                   // fila (base 0) de la cabecera de la tabla de eventos
    H.texto(evBase - 1, 0, 'Eventos del ciclo de vida (hasta 8): sustituciones mayores, reparaciones extraordinarias y paradas programadas', S.negrita);
    ['Concepto', 'Año', 'Tipo (sustitucion / reparacion / parada)', 'Importe (€)', 'Días de parada'].forEach((t, i) => H.texto(evBase, i, t, S.cab));
    const evs = (o.eventos || []).slice(0, 8);
    for (let j = 0; j < 8; j++) {
      const e = evs[j], r0 = evBase + 1 + j;
      H.set(r0, 0, e ? { t: String(e.concepto || e.tipo || 'Evento'), s: S.entrada } : { b: true, s: S.entrada });
      H.set(r0, 1, e ? { n: Math.round(+e.anio || 0), s: S.entrada } : { b: true, s: S.entrada });
      H.set(r0, 2, e ? { t: String(e.tipo || 'reparacion'), s: S.entrada } : { b: true, s: S.entrada });
      H.set(r0, 3, e ? { n: +e.importe || 0, s: S.entrada } : { b: true, s: S.entrada });
      H.set(r0, 4, e ? { n: +e.dias || 0, s: S.entrada } : { b: true, s: S.entrada });
    }
    const rg = col => `Hipotesis!$${col}$${evBase + 2}:$${col}$${evBase + 9}`;
    const evAnio = rg('B'), evImp = rg('D'), evDias = rg('E');
    const lista = (k, valores) => H.validaciones.push({ ref: dir[k].split('!')[1].replace(/\$/g, ''), lista: valores });
    lista('financiacion', 'contado,prestamo,leasing,renting,operativo,personalizada');
    lista('mantModo', 'pct,horas,contrato');
    lista('energia', 'diesel,electrico');
    const h = k => dir[k] || (k === 'ivaRecuperablePct' ? '""' : '0');   // si falta un dato de IVA: sin IVA

    // ----- Hoja Calculo -----
    const C = new Hoja('Calculo', [52, 20, 52]);
    C.texto(0, 0, 'Cálculo del primer año y parámetros de financiación', S.titulo);
    ['Concepto', 'Valor', 'Definición'].forEach((t, i) => C.texto(2, i, t, S.cab));
    const ref = {};
    let cf = 3;
    const calc = (nombre, etq, formula, nota, estilo) => {
      C.texto(cf, 0, etq); C.form(cf, 1, formula, estilo == null ? S.dec2 : estilo); C.texto(cf, 2, nota || '');
      ref[nombre] = `Calculo!$B$${cf + 1}`; cf++;
    };
    const cab = t => { C.texto(cf, 0, t, S.negrita); cf++; };
    const R = k => ref[k];

    cab('Horas y producción');
    calc('hs', 'Horas programadas', `${h('horasDia')}*${h('diasAnio')}`, 'horas/día × días/año');
    calc('ha', 'Horas disponibles', `${R('hs')}*${h('disponibilidad')}/100`, 'programadas × disponibilidad mecánica');
    calc('hp', 'Horas productivas (capacidad)', `${R('ha')}*${h('utilizacion')}/100`, 'disponibles × utilización efectiva');
    calc('cap', 'Capacidad anual (t)', `${R('hp')}*${h('tphEfectivo')}`, 'horas productivas × producción efectiva');
    calc('hNec', 'Horas necesarias para la demanda', `IF(${h('tphEfectivo')}>0,${h('tonAnuales')}/${h('tphEfectivo')},0)`, 'toneladas disponibles / producción efectiva');
    calc('hUso', 'Horas realmente operadas', `IF(${h('tphEfectivo')}>0,MIN(${R('hp')},${R('hNec')}),0)`, 'mínimo entre capacidad y necesidad');
    calc('trat', 'Toneladas realmente tratadas', `MIN(${R('cap')},${h('tonAnuales')})`, 'mínimo entre capacidad anual y demanda');
    calc('N', 'Horizonte de análisis (años)', `MAX(1,MIN(15,ROUND(${h('horizonte')},0)))`, '', S.ent0);
    cab('IVA (importes de entrada sin IVA)');
    calc('ivaT', 'Tipo de IVA', `MIN(1,MAX(0,${h('ivaPct')})/100)`, '', S.dec2);
    calc('ivaR', 'Parte recuperable del IVA', `IF(ISNUMBER(${h('ivaRecuperablePct')}),MIN(1,MAX(0,${h('ivaRecuperablePct')})/100),1)`, 'por defecto 100 %', S.dec2);
    calc('nr', 'Tasa de IVA no recuperable (coste)', `${R('ivaT')}*(1-${R('ivaR')})`, 'IVA × (1 − parte recuperable)', S.dec2);
    calc('fI', 'Factor de IVA no recuperable', `1+${R('nr')}`, 'se aplica a gastos sujetos a IVA', S.dec2);
    cab('Inversión');
    calc('neto', 'Precio neto de la máquina', `${h('precio')}*(1-MIN(100,${h('descuentoPct')})/100)`, 'precio de lista menos descuento, sin IVA');
    calc('invBase', 'Inversión sin IVA', `${R('neto')}+${h('transporte')}+${h('puestaEnMarcha')}+${h('formacion')}+${h('opcionales')}`, 'máquina + transporte + puesta en marcha + formación + opcionales');
    calc('nrCompra', 'IVA no recuperable de la compra', `IF(OR(${h('financiacion')}="leasing",${h('financiacion')}="renting",${h('financiacion')}="operativo"),0,${R('nr')})`, 'en leasing y renting el IVA va en las cuotas', S.dec2);
    calc('inv', 'Inversión total', `${R('invBase')}*(1+${R('nrCompra')})`, 'sin IVA + IVA no recuperable de la compra');
    cab('OPEX del año 1');
    calc('energia', 'Energía (combustible o electricidad)', `IF(${h('energia')}="electrico",${h('consumoKwh')}*${h('precioKwh')},${h('consumoLh')}*${h('precioCombustible')})*${R('hUso')}*${R('fI')}`, 'consumo × precio × horas operadas (con IVA no recuperable)');
    calc('adblue', 'AdBlue', `IF(${h('energia')}="electrico",0,${h('adblueEurH')})*${R('hUso')}*${R('fI')}`);
    calc('desgaste', 'Cuchillas y desgaste', `${h('desgasteEurH')}*${R('hUso')}*${R('fI')}`);
    calc('lub', 'Lubricantes y filtros', `${h('lubFiltrosEurH')}*${R('hUso')}*${R('fI')}`);
    calc('manip', 'Manipulación y alimentación', `${h('manipulacionEurH')}*${R('hUso')}*${R('fI')}`);
    calc('otrosCons', 'Otros consumibles', `${h('otrosConsumiblesEurH')}*${R('hUso')}*${R('fI')}`);
    calc('mano', 'Mano de obra operativa', `${h('operarios')}*${h('costeHoraPersonal')}*${R('hUso')}`);
    calc('mantH', 'Mantenimiento por hora (variable)', `IF(${h('mantModo')}="horas",${h('mantEurH')}*${R('hUso')},0)*${R('fI')}`, 'solo si el modo es "horas"');
    calc('mantF', 'Mantenimiento anual (provisión o contrato)', `IF(${h('mantModo')}="contrato",${h('mantContratoAnual')},IF(${h('mantModo')}="horas",0,${h('mantPct')}/100*${R('neto')}))*${R('fI')}`, 'un solo modo, sin duplicar');
    calc('seguro', 'Seguros', `${h('seguroPct')}/100*${R('neto')}`);
    calc('admin', 'Costes administrativos', `${h('administracionAnual')}*${R('fI')}`);
    calc('alq', 'Alquiler de instalaciones', `${h('alquilerAnual')}*${R('fI')}`);
    calc('pers', 'Personal fijo', h('personalFijoAnual'));
    calc('disp', 'Costes de disponibilidad', `${h('disponibilidadAnual')}*${R('fI')}`);
    calc('otrosF', 'Otros gastos generales', `${h('otrosFijosAnual')}*${R('fI')}`);
    calc('variable', 'OPEX variable', `${R('energia')}+${R('adblue')}+${R('desgaste')}+${R('lub')}+${R('manip')}+${R('otrosCons')}+${R('mano')}+${R('mantH')}`);
    calc('fijo', 'OPEX fijo', `${R('mantF')}+${R('seguro')}+${R('admin')}+${R('alq')}+${R('pers')}+${R('disp')}+${R('otrosF')}`);
    calc('opex1', 'OPEX total año 1', `${R('variable')}+${R('fijo')}`);
    calc('mant', 'Del cual mantenimiento', `${R('mantH')}+${R('mantF')}`);
    calc('otros', 'OPEX sin mantenimiento', `${R('opex1')}-${R('mant')}`);
    calc('varOtros', 'Variable sin energía ni mantenimiento por hora', `${R('variable')}-${R('energia')}-${R('mantH')}`, 'proporcional a las horas operadas');
    calc('fijoSinMant', 'Fijo sin mantenimiento', `${R('fijo')}-${R('mantF')}`);
    cab('Ingresos');
    calc('ingU', 'Ingreso por tonelada', `${h('precioServicio')}+${h('ingresoMaterial')}`, 'servicio + valorización', S.dec2);
    calc('rev1', 'Ingresos año 1', `${R('trat')}*${R('ingU')}`);
    cab('Financiación');
    calc('owned', 'Máquina en propiedad (1) o renting/alquiler (0)', `IF(OR(${h('financiacion')}="renting",${h('financiacion')}="operativo"),0,1)`, '', S.ent0);
    calc('C', 'Inversión en propiedad', `${R('owned')}*${R('inv')}`);
    calc('resid', 'Valor residual al final del horizonte', `${R('owned')}*IF(${h('depMercadoPct')}>0,${R('invBase')}*(1-MIN(${h('depMercadoPct')},100)/100)^${R('N')},${h('residualPct')}/100*${R('invBase')})`, 'curva de valor de mercado si se indica; si no, % fijo');
    calc('entrada', 'Entrada inicial', `IF(${R('owned')}=0,0,IF(${h('financiacion')}="contado",${R('C')},${h('entradaPct')}/100*${R('C')}))`);
    calc('L', 'Capital financiado', `IF(OR(${h('financiacion')}="prestamo",${h('financiacion')}="leasing",${h('financiacion')}="personalizada"),${R('C')}-${R('entrada')},0)`);
    calc('n', 'Plazo (años)', `MAX(1,ROUND(${h('plazo')},0))`, '', S.ent0);
    calc('g', 'Carencia (años)', `MIN(MAX(0,ROUND(${h('carencia')},0)),${R('n')}-1)`, '', S.ent0);
    calc('m', 'Años de amortización', `${R('n')}-${R('g')}`, '', S.ent0);
    calc('r', 'Tipo de interés anual', `${h('tin')}/100`, '', S.dec2);
    calc('B', 'Pago final (opción de compra o valor residual pactado)', `IF(${h('financiacion')}="leasing",${h('opcionCompraPct')}/100*${R('C')},IF(${h('financiacion')}="personalizada",${R('resid')},0))`);
    calc('A', 'Cuota anual del periodo de amortización', `IF(${R('L')}>0,PMT(${R('r')},${R('m')},-${R('L')},${R('B')}),0)`, 'anualidad constante tras la carencia');
    calc('comis', 'Comisión de apertura', `${h('comisionPct')}/100*${R('L')}`);
    calc('venta', 'Valor de venta/residual al final', `IF(${R('owned')}=0,0,IF(${h('financiacion')}="leasing",0,${R('resid')}))`);
    calc('vida', 'Vida útil contable (años)', `MAX(1,ROUND(IF(${h('vidaUtil')}>0,${h('vidaUtil')},10),0))`, '', S.ent0);
    calc('dep', 'Amortización contable anual', `IF(${R('owned')}=1,(${R('C')}-${R('resid')})/${R('vida')},0)`, 'lineal sobre el valor amortizable');
    calc('renta', 'Cuota anual de renting/alquiler (gasto operativo)', `IF(${R('owned')}=0,${h('rentaAnual')}*${R('fI')},0)`, 'con IVA no recuperable');

    // ----- Hoja Proyeccion -----
    const P = new Hoja('Proyeccion', [8, 10, 16, 16, 16, 14, 16, 16, 14, 16, 16, 16, 12, 16, 14, 16, 16, 16, 16, 16, 16, 12, 12, 12, 16, 16, 16, 16, 16, 12]);
    P.texto(0, 0, 'Proyección anual, cuadro de amortización y flujos de caja (hasta 15 años; las filas fuera del horizonte quedan en blanco)', S.titulo);
    const cabs = ['Año', 'Factor inflación', 'Ingresos', 'OPEX', 'EBITDA', 'Amortización contable', 'EBIT', 'Saldo inicial deuda', 'Intereses', 'Amortización deuda', 'Cuota', 'Saldo final deuda', 'Comisión', 'Beneficio antes de impuestos', 'Impuesto', 'Beneficio neto', 'Flujo del proyecto', 'Flujo del accionista', 'Acumulado proyecto', 'Flujo descontado', 'Acumulado descontado', 'Aux. payback', 'Aux. payback desc.', 'Días de parada', 'Eventos extraordinarios', 'Horas productivas del año', 'Capacidad del año', 'Horas operadas del año', 'Toneladas tratadas del año', 'Factor de horas'];
    cabs.forEach((t, i) => P.texto(2, i, t, S.cab));
    const imp = `${h('impuesto')}/100`, disc = `${h('tasaDescuento')}/100`;
    const cierre = k => `IF(A${k}=${R('N')},${R('venta')}+${h('capitalCirculante')},0)`;
    // fila de año 0 (fila 4 de la hoja)
    P.num(3, 0, 0, S.ent0);
    P.form(3, 16, `-(${R('C')}+${h('capitalCirculante')})`, S.dec2);
    P.form(3, 17, `-(${R('entrada')}+${h('capitalCirculante')})`, S.dec2);
    P.form(3, 18, 'Q4', S.dec2); P.form(3, 19, 'Q4', S.dec2); P.form(3, 20, 'Q4', S.dec2);
    for (let t = 1; t <= 15; t++) {
      const r0 = 3 + t, k = r0 + 1, kp = k - 1;                 // r0: fila base 0; k: número de fila en Excel
      const si = f => `IF(A${k}>${R('N')},"",${f})`;
      P.num(r0, 0, t, S.ent0);
      P.form(r0, 1, si(`(1+${h('inflacion')}/100)^(A${k}-1)`), S.dec2);
      P.form(r0, 2, si(`AC${k}*${R('ingU')}*B${k}`), S.dec2);
      const ge = `IF(ISNUMBER(${h('variacionEnergia')}),(1+${h('variacionEnergia')}/100)^(A${k}-1),B${k})`;
      const agf = `(1+${h('envejecimientoMant')}/100)^(A${k}-1)`;
      P.form(r0, 3, si(`AD${k}*(${R('varOtros')}*B${k}+${R('energia')}*${ge}+${R('mantH')}*B${k}*${agf})+${R('fijoSinMant')}*B${k}+${R('mantF')}*B${k}*${agf}+Y${k}+${R('renta')}+IF(${h('financiacion')}="leasing",${R('nr')}*K${k},0)`), S.dec2);
      P.form(r0, 4, si(`C${k}-D${k}`), S.dec2);
      P.form(r0, 5, si(`IF(A${k}<=${R('vida')},${R('dep')},0)`), S.dec2);
      P.form(r0, 6, si(`E${k}-F${k}`), S.dec2);
      P.form(r0, 7, si(t === 1 ? R('L') : `L${kp}`), S.dec2);
      P.form(r0, 8, si(`H${k}*${R('r')}`), S.dec2);
      P.form(r0, 9, si(`IF(A${k}>${R('n')},0,IF(A${k}<=${R('g')},0,IF(A${k}=${R('n')},H${k},${R('A')}-I${k})))`), S.dec2);
      P.form(r0, 10, si(`I${k}+J${k}`), S.dec2);
      P.form(r0, 11, si(`H${k}-J${k}`), S.dec2);
      P.form(r0, 12, si(t === 1 ? R('comis') : '0'), S.dec2);
      P.form(r0, 13, si(`G${k}-I${k}-M${k}`), S.dec2);
      P.form(r0, 14, si(`${imp}*MAX(0,N${k})`), S.dec2);
      P.form(r0, 15, si(`N${k}-O${k}`), S.dec2);
      P.form(r0, 16, si(`E${k}-${imp}*MAX(0,G${k})+${cierre(k)}`), S.dec2);
      P.form(r0, 17, si(`E${k}-O${k}-K${k}-M${k}+${cierre(k)}`), S.dec2);
      P.form(r0, 18, si(`S${kp}+Q${k}`), S.dec2);
      P.form(r0, 19, si(`Q${k}/(1+${disc})^A${k}`), S.dec2);
      P.form(r0, 20, si(`U${kp}+T${k}`), S.dec2);
      P.form(r0, 21, si(`IF(AND($Q$4<0,S${kp}<0,S${k}>=0,Q${k}>0),(A${k}-1)+(-S${kp})/Q${k},"")`), S.dec2);
      P.form(r0, 22, si(`IF(AND($Q$4<0,U${kp}<0,U${k}>=0,T${k}>0),(A${k}-1)+(-U${kp})/T${k},"")`), S.dec2);
      P.form(r0, 23, si(`SUMIFS(${evDias},${evAnio},A${k})`), S.dec2);
      P.form(r0, 24, si(`SUMIFS(${evImp},${evAnio},A${k})*${R('fI')}`), S.dec2);
      P.form(r0, 25, si(`MAX(0,${h('diasAnio')}-X${k})*${h('horasDia')}*${h('disponibilidad')}/100*${h('utilizacion')}/100`), S.dec2);
      P.form(r0, 26, si(`Z${k}*${h('tphEfectivo')}`), S.dec2);
      P.form(r0, 27, si(`IF(${h('tphEfectivo')}>0,MIN(Z${k},${R('hNec')}),0)`), S.dec2);
      P.form(r0, 28, si(`MIN(AA${k},${h('tonAnuales')})`), S.dec2);
      P.form(r0, 29, si(`IF(${R('hUso')}>0,AB${k}/${R('hUso')},0)`), S.dec2);
    }

    // ----- Hoja Resumen -----
    const Rz = new Hoja('Resumen', [48, 22, 70]);
    Rz.texto(0, 0, 'Análisis económico y rentabilidad · OLNOVA', S.titulo);
    Rz.texto(1, 0, `Máquina: ${o.maq.marca} ${o.maq.modelo} · Escenario: ${o.escenario}${o.cliente ? ' · Cliente: ' + o.cliente : ''}${o.proyecto ? ' · Proyecto: ' + o.proyecto : ''}`);
    Rz.texto(2, 0, 'Modifique las celdas amarillas de la hoja Hipotesis: todo lo demás se recalcula. Resultados orientativos, no previsiones garantizadas.');
    ['Indicador', 'Valor', 'Definición'].forEach((t, i) => Rz.texto(4, i, t, S.cab));
    let rf = 5;
    const ind = (etq, f, def, estilo) => { Rz.texto(rf, 0, etq); Rz.form(rf, 1, f, estilo == null ? S.dec2 : estilo); Rz.texto(rf, 2, def || ''); rf++; };
    ind('Toneladas tratadas al año', R('trat'), 'mínimo entre capacidad anual y demanda', S.ent0);
    ind('Horas operadas al año', R('hUso'), 'horas de funcionamiento real', S.ent0);
    ind('OPEX anual (año 1)', R('opex1'), 'suma de costes variables y fijos de caja');
    ind('OPEX por hora programada', `IF(${R('hs')}>0,${R('opex1')}/${R('hs')},"")`, 'OPEX / horas programadas');
    ind('OPEX por hora operada', `IF(${R('hUso')}>0,${R('opex1')}/${R('hUso')},"")`, 'OPEX / horas operadas');
    ind('OPEX por tonelada', `IF(${R('trat')}>0,${R('opex1')}/${R('trat')},"")`, 'OPEX / toneladas tratadas');
    ind('Coste energético por tonelada', `IF(${R('trat')}>0,${R('energia')}/${R('trat')},"")`, 'combustible o electricidad / toneladas tratadas');
    ind('Costes extraordinarios del horizonte', 'SUM(Proyeccion!Y5:Y19)', 'sustituciones mayores y reparaciones extraordinarias');
    ind('IVA no recuperable en la inversión', `${R('inv')}-${R('invBase')}`, 'coste adicional de la compra que no se recupera de Hacienda');
    ind('IVA no recuperable en el OPEX del año 1', `(${R('opex1')}-${R('mano')}-${R('seguro')}-${R('pers')})*${R('nr')}/${R('fI')}`, 'parte del OPEX que corresponde a IVA no recuperable');
    ind('IVA recuperable a adelantar (caja)', `${R('owned')}*IF(OR(${h('financiacion')}="leasing",${h('financiacion')}="renting",${h('financiacion')}="operativo"),0,1)*${R('invBase')}*${R('ivaT')}*${R('ivaR')}+((${R('opex1')}-${R('mano')}-${R('seguro')}-${R('pers')})/${R('fI')}+IF(${R('owned')}=0,${h('rentaAnual')},0))*${R('ivaT')}*${R('ivaR')}*MIN(24,MAX(0,${h('ivaDesfaseMeses')}))/12`, 'solo informativo: dinero que hay que anticipar hasta la devolución; no entra en el VAN');
    ind('Inversión total', R('inv'), 'máquina + transporte + puesta en marcha + formación + opcionales');
    ind('EBITDA año 1', 'Proyeccion!E5', 'ingresos − OPEX; sin amortización, intereses ni impuestos');
    ind('Margen EBITDA', `IF(Proyeccion!C5>0,Proyeccion!E5/Proyeccion!C5,"")`, 'EBITDA / ingresos', S.dec2);
    ind('ROI contable', `IF(AND(${R('owned')}=1,${R('inv')}>0),AVERAGE(Proyeccion!P5:P19)/${R('inv')},"No aplica")`, 'beneficio neto medio anual / inversión inicial');
    ind('ROIC', `IF(AND(${R('owned')}=1,${R('inv')}+${h('capitalCirculante')}>0),AVERAGE(Proyeccion!G5:G19)*(1-${imp})/(${R('inv')}+${h('capitalCirculante')}),"No aplica")`, 'NOPAT medio / (inversión + capital circulante)');
    ind('Payback simple (años)', 'IFERROR(SMALL(Proyeccion!V5:V19,1),"No se recupera")', 'años hasta recuperar la inversión (flujo del proyecto)');
    ind('Payback descontado (años)', 'IFERROR(SMALL(Proyeccion!W5:W19,1),"No se recupera")', 'igual, con el valor temporal del dinero');
    ind('VAN', `Proyeccion!Q4+NPV(${disc},Proyeccion!Q5:Q19)`, 'valor actual neto de los flujos del proyecto');
    ind('TIR del proyecto', 'IFERROR(IF(IRR(Proyeccion!Q4:Q19)>10,"Sin solución",IRR(Proyeccion!Q4:Q19)),"Sin solución")', 'tasa que anula el VAN; si hay varias soluciones priorice el VAN', S.dec2);
    ind('TIR del accionista', 'IFERROR(IF(IRR(Proyeccion!R4:R19)>10,"Sin solución",IRR(Proyeccion!R4:R19)),"Sin solución")', 'sobre el flujo tras financiación');
    ind('TCO total del horizonte', `${R('C')}+SUM(Proyeccion!D5:D19)+SUM(Proyeccion!I5:I19)+SUM(Proyeccion!M5:M19)-${R('venta')}`, 'inversión + OPEX + gastos financieros − valor residual');
    ind('TCO por tonelada', `IF(${R('trat')}>0,(${R('C')}+SUM(Proyeccion!D5:D19)+SUM(Proyeccion!I5:I19)+SUM(Proyeccion!M5:M19)-${R('venta')})/(${R('trat')}*${R('N')}),"")`, 'TCO / toneladas tratadas en el horizonte');
    ind('Punto de equilibrio operativo (t/año)', `IF(AND(${R('hUso')}>0,${h('tphEfectivo')}>0,${R('ingU')}-${R('variable')}/${R('hUso')}/${h('tphEfectivo')}>0),${R('fijo')}/(${R('ingU')}-${R('variable')}/${R('hUso')}/${h('tphEfectivo')}),"")`, 'OPEX fijo / margen de contribución por tonelada', S.ent0);

    // ----- Hoja Comparador (valores calculados por el motor) -----
    const K = new Hoja('Comparador', [44, 24, 24, 24, 24, 24]);
    K.texto(0, 0, 'Comparador multimáquina (valores calculados en el portal con las mismas condiciones; para recalcular edite el modelo en las otras hojas)', S.titulo);
    K.texto(2, 0, 'Indicador', S.cab);
    o.comparativa.forEach((x, i) => K.texto(2, i + 1, x.nombre, S.cab));
    const filas = [
      ['Inversión total', r => r.inversion.total], ['Toneladas tratadas', r => r.horas.trat], ['Horas operadas', r => r.horas.hUso],
      ['OPEX año 1', r => r.opex.total], ['OPEX por tonelada', r => r.indicadores.opexPorTonelada], ['TCO por tonelada', r => r.indicadores.tcoTon],
      ['EBITDA año 1', r => r.indicadores.ebitdaAnio1], ['VAN', r => r.indicadores.van], ['TIR del proyecto', r => r.indicadores.tir],
      ['ROI contable', r => r.indicadores.roi], ['Payback simple (años)', r => r.indicadores.payback]
    ];
    filas.forEach(([etq, f], j) => {
      K.texto(3 + j, 0, etq);
      o.comparativa.forEach((x, i) => {
        if (!x.r.ok) { K.texto(3 + j, i + 1, 'Faltan datos'); return; }
        const v = f(x.r);
        if (v == null || !isFinite(v)) K.texto(3 + j, i + 1, '—'); else K.num(3 + j, i + 1, +v.toFixed(6), S.dec2);
      });
    });
    const extra = [];
    const ETQF = { contado: 'Compra al contado', prestamo: 'Préstamo', leasing: 'Leasing', renting: 'Renting / alquiler' };

    // ----- Hoja Comprar-Alquilar (valores del portal: flujos del accionista) -----
    if (o.compra && o.compra.filas) {
      const Q = new Hoja('Comprar-Alquilar', [46, 22, 22, 22, 22]);
      Q.texto(0, 0, 'Comprar o alquilar: valores calculados en el portal con las mismas condiciones de trabajo (flujos del accionista; importes sin IVA). No se recalculan al editar las otras hojas.', S.titulo);
      const ok = o.compra.filas.filter(f => f.ok);
      Q.texto(2, 0, 'Concepto', S.cab);
      ok.forEach((f, i) => Q.texto(2, i + 1, ETQF[f.tipo] || f.tipo, S.cab));
      const cuenta = (etq, fn, est) => { const r0 = Q.nextRow = (Q.nextRow == null ? 3 : Q.nextRow + 1) - 0; Q.texto(r0, 0, etq); ok.forEach((f, i) => { const v = fn(f); if (v == null || (typeof v === 'number' && !isFinite(v))) Q.texto(r0, i + 1, '—'); else if (typeof v === 'string') Q.texto(r0, i + 1, v); else Q.num(r0, i + 1, +v.toFixed(6), est || S.dec2); }); };
      Q.nextRow = null;
      cuenta('Desembolso inicial (€)', f => f.desembolsoInicial);
      cuenta('Pago anual, año 1 (€)', f => f.pagoAnual1);
      cuenta('Pagos totales en el horizonte (€)', f => f.pagosTotales);
      cuenta('Coste financiero total (€)', f => f.costeFinanciero);
      cuenta('Valor de venta al final (€)', f => f.valorFinal);
      cuenta('OPEX año 1, incluida la cuota de renting (€)', f => f.opexAnio1);
      cuenta('EBITDA año 1 (€)', f => f.ebitdaAnio1);
      cuenta('TCO (€)', f => f.tco);
      cuenta('TCO por tonelada (€/t)', f => f.tcoTon);
      cuenta('VAN del accionista (€)', f => f.van);
      cuenta('TIR del accionista', f => (f.desembolsoInicial <= 0 ? 'Sin inversión inicial' : f.tir), S.pct);
      cuenta('Payback (años)', f => (f.desembolsoInicial <= 0 ? 'Sin inversión inicial' : f.payback));
      cuenta('Flujo acumulado final (€)', f => f.acumuladoFinal);
      let r1 = (Q.nextRow || 3) + 2;
      Q.texto(r1, 0, 'Flujo de caja acumulado del accionista (€)', S.negrita);
      Q.texto(r1 + 1, 0, 'Año', S.cab);
      ok.forEach((f, i) => Q.texto(r1 + 1, i + 1, ETQF[f.tipo] || f.tipo, S.cab));
      const n = ok.length ? ok[0].acumulado.length : 0;
      for (let t = 0; t < n; t++) {
        Q.num(r1 + 2 + t, 0, t, S.ent0);
        ok.forEach((f, i) => Q.num(r1 + 2 + t, i + 1, +f.acumulado[t].toFixed(6), S.dec2));
      }
      r1 = r1 + 3 + n;
      Q.texto(r1, 0, 'Cuota anual de renting que iguala a la compra', S.negrita);
      ['Comparación', 'Iguala el VAN (€/año)', 'Iguala el TCO (€/año)'].forEach((t, i) => Q.texto(r1 + 1, i, t, S.cab));
      (o.compra.equilibrio || []).forEach((e, j) => {
        Q.texto(r1 + 2 + j, 0, 'Frente a ' + (ETQF[e.contra] || e.contra).toLowerCase());
        if (e.porVan == null) Q.texto(r1 + 2 + j, 1, 'Sin cuota en el rango'); else Q.num(r1 + 2 + j, 1, +e.porVan.toFixed(2), S.dec2);
        if (e.porTco == null) Q.texto(r1 + 2 + j, 2, '—'); else Q.num(r1 + 2 + j, 2, +e.porTco.toFixed(2), S.dec2);
      });
      const rn = r1 + 3 + (o.compra.equilibrio || []).length;
      Q.texto(rn, 0, 'Notas: en renting la cuota es gasto operativo, sin valor residual ni inversión; en leasing se paga la opción de compra y no se valora la venta posterior; el tratamiento contable real depende del contrato.', S.texto);
      extra.push(Q);
    }

    // ----- Hoja Enfoque-Demanda (capacidad con fórmulas; VAN calculados en el portal) -----
    if (o.enfoques && o.enfoques.length) {
      const E = new Hoja('Enfoque-Demanda', [52, 24, 24, 24, 24, 24]);
      E.texto(0, 0, 'Enfoque de demanda: A (demanda fija) frente a B (potencial productivo). Solo se contabilizan ingresos por la demanda adicional declarada y justificada. Las celdas amarillas son editables y recalculan las filas con fórmula; los VAN son valores del portal.', S.titulo);
      E.texto(2, 0, 'Concepto', S.cab);
      o.enfoques.forEach((x, i) => E.texto(2, i + 1, x.nombre, S.cab));
      const L = ['Capacidad efectiva anual (t)', 'Demanda base (t/año)', 'Demanda adicional justificada (t/año)', 'Ingreso unitario, año 1 (€/t)',
        'Toneladas tratadas · enfoque A (t)', 'Toneladas tratadas · enfoque B (t)', 'Ocupación · enfoque A', 'Ocupación · enfoque B', 'Capacidad ociosa · B (t)',
        'Demanda no atendida · B (t)', 'Ingresos adicionales, año 1 · B − A (€)', 'Demanda adicional necesaria para ocupar la máquina (t)',
        'VAN · enfoque A (€)', 'VAN · enfoque B (€)', 'Diferencia de VAN (B − A) (€)', 'VAN a plena capacidad (hipotético, no contabilizado) (€)'];
      L.forEach((t, j) => E.texto(3 + j, 0, t, j < 4 ? S.negrita : S.normal));
      o.enfoques.forEach((x, i) => {
        const c = i + 1, cl = colL(c);
        if (!x.e || !x.e.ok) { E.texto(3, c, 'Faltan datos'); return; }
        const e = x.e;
        const ingU = e.tratA > 0 ? e.rA.anios[0].ingresos / e.tratA : 0;
        E.num(3, c, +e.cap.toFixed(4), S.dec2);
        E.num(4, c, +e.base.toFixed(4), S.entrada);
        E.num(5, c, +e.adicional.toFixed(4), S.entrada);
        E.num(6, c, +ingU.toFixed(6), S.entrada);
        E.form(7, c, `MIN(${cl}4,${cl}5)`, S.dec2);
        E.form(8, c, `MIN(${cl}4,${cl}5+${cl}6)`, S.dec2);
        E.form(9, c, `IF(${cl}4>0,${cl}8/${cl}4,"")`, S.pct);
        E.form(10, c, `IF(${cl}4>0,${cl}9/${cl}4,"")`, S.pct);
        E.form(11, c, `MAX(0,${cl}4-${cl}9)`, S.dec2);
        E.form(12, c, `MAX(0,${cl}5+${cl}6-${cl}9)`, S.dec2);
        E.form(13, c, `(${cl}9-${cl}8)*${cl}7`, S.dec2);
        E.form(14, c, `MAX(0,${cl}4-${cl}5)`, S.dec2);
        if (e.conIngresos) {
          E.num(15, c, +e.vanA.toFixed(4), S.dec2); E.num(16, c, +e.vanB.toFixed(4), S.dec2);
          E.form(17, c, `${cl}17-${cl}16`, S.dec2);
          E.num(18, c, +e.vanPleno.toFixed(4), S.dec2);
        } else { [15, 16, 17, 18].forEach(r => E.texto(r, c, 'Sin precio de servicio')); }
      });
      E.texto(20, 0, 'Notas: «plena capacidad» es un techo teórico si existiera demanda para ocupar la máquina; no es una previsión ni forma parte del resultado B. Importes sin IVA.', S.texto);
      extra.push(E);
    }
    return [Rz, H, C, P, K].concat(extra);
  }

  function exportar(o) {
    const blob = libro(construir(o));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = o.nombreArchivo || 'analisis-economico-olnova.xlsx';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  const API = { construir, libro, exportar, colL };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.ExcelOlnova = API;
})(typeof window !== 'undefined' ? window : globalThis);
