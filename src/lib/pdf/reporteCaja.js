import PDFDocument from 'pdfkit';

const MARGEN = 50;

function fmtBs(valor) {
  return `Bs ${Number(valor).toFixed(2)}`;
}

function fmtFecha(fecha) {
  return fecha ? new Date(fecha).toLocaleString('es-BO') : '—';
}

function nuevaPaginaSiHaceFalta(doc, alturaFila) {
  const limite = doc.page.height - doc.page.margins.bottom;
  if (doc.y + alturaFila > limite) {
    doc.addPage();
    return true;
  }
  return false;
}

function dibujarEncabezadoTabla(doc) {
  doc.font('Helvetica-Bold').fontSize(9);
  doc.text('Hora', MARGEN, doc.y, { continued: true, width: 90 });
  doc.text('Tipo', MARGEN + 90, doc.y, { continued: true, width: 70 });
  doc.text('Concepto', MARGEN + 160, doc.y, { continued: true, width: 180 });
  doc.text('Canal', MARGEN + 340, doc.y, { continued: true, width: 80 });
  doc.text('Monto', MARGEN + 420, doc.y, { width: 90, align: 'right' });
  doc.moveDown(0.3);
  doc.font('Helvetica').fontSize(9);
}

/**
 * Genera el PDF de cierre de caja de una jornada. A4, con salto de página
 * manual (pdfkit permite controlar exactamente dónde corta la tabla de
 * movimientos, a diferencia de un motor de layout automático).
 */
export function generarReportePdfJornada({ jornada, resumen, movimientos, exportadoPor }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: MARGEN, bufferPages: true });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const hoy = new Date();

    // 1. Encabezado
    doc.font('Helvetica-Bold').fontSize(16).text('Arena Gym — Cierre de caja');
    doc.font('Helvetica').fontSize(10);
    doc.text(`Jornada #${jornada.id_jornada}`);
    doc.text(`Fecha: ${fmtFecha(hoy)}`);
    doc.moveDown();

    // 2. Datos
    doc.font('Helvetica-Bold').fontSize(11).text('Datos de la jornada');
    doc.font('Helvetica').fontSize(10);
    doc.text(`Apertura: ${fmtFecha(jornada.fecha_apertura)}`);
    doc.text(`Cierre: ${fmtFecha(jornada.fecha_cierre)}`);
    doc.text(`Estado: ${jornada.estado}`);
    doc.moveDown();

    // 3. Resumen
    doc.font('Helvetica-Bold').fontSize(11).text('Resumen');
    doc.font('Helvetica').fontSize(10);
    doc.text(`Saldo inicial: ${fmtBs(resumen.saldo_inicial_efectivo)}`);
    doc.text(`Ingresos efectivo: ${fmtBs(resumen.ingresos_efectivo)}`);
    doc.text(`Ingresos QR: ${fmtBs(resumen.ingresos_qr)}`);
    doc.text(`Ingresos transferencia: ${fmtBs(resumen.ingresos_transferencia)}`);
    doc.text(`Ingresos tarjeta: ${fmtBs(resumen.ingresos_tarjeta)}`);
    doc.text(`Otros ingresos efectivo: ${fmtBs(resumen.otros_ingresos_efectivo)}`);
    doc.text(`Egresos: ${fmtBs(resumen.egresos_efectivo)}`);
    doc.text(`Efectivo esperado: ${fmtBs(resumen.efectivo_esperado)}`);
    doc.text(`Efectivo contado: ${resumen.efectivo_contado === null ? '—' : fmtBs(resumen.efectivo_contado)}`);

    const diferencia = resumen.diferencia === null ? null : Number(resumen.diferencia);
    doc.font('Helvetica-Bold');
    if (diferencia !== null && diferencia !== 0) doc.fillColor('red');
    doc.text(`Diferencia: ${diferencia === null ? '—' : fmtBs(diferencia)}`);
    doc.fillColor('black').font('Helvetica');

    if (resumen.anulaciones_posteriores && resumen.anulaciones_posteriores.cantidad > 0) {
      doc
        .fillColor('#92400e')
        .text(
          `${resumen.anulaciones_posteriores.cantidad} anulación(es) posteriores al cierre, por ${fmtBs(resumen.anulaciones_posteriores.monto)}`
        )
        .fillColor('black');
    }
    doc.moveDown();

    // 4. Detalle de movimientos
    doc.font('Helvetica-Bold').fontSize(11).text('Detalle de movimientos');
    doc.moveDown(0.3);
    dibujarEncabezadoTabla(doc);
    for (const mov of movimientos) {
      if (nuevaPaginaSiHaceFalta(doc, 16)) {
        dibujarEncabezadoTabla(doc);
      }
      const y = doc.y;
      doc.text(fmtFecha(mov.fecha_hora), MARGEN, y, { continued: true, width: 90 });
      doc.text(mov.tipo, MARGEN + 90, y, { continued: true, width: 70 });
      doc.text(mov.concepto, MARGEN + 160, y, { continued: true, width: 180 });
      doc.text(mov.canal_cobro || '—', MARGEN + 340, y, { continued: true, width: 80 });
      doc.text(fmtBs(mov.monto), MARGEN + 420, y, { width: 90, align: 'right' });
    }
    doc.moveDown();

    // 5. Anulaciones posteriores al cierre (sección aparte)
    const detalleAnulaciones = resumen.anulaciones_posteriores?.detalle || [];
    if (detalleAnulaciones.length > 0) {
      nuevaPaginaSiHaceFalta(doc, 60);
      doc.font('Helvetica-Bold').fontSize(11).text('Anulaciones posteriores al cierre');
      doc.font('Helvetica').fontSize(9);
      for (const a of detalleAnulaciones) {
        nuevaPaginaSiHaceFalta(doc, 14);
        doc.text(
          `${fmtFecha(a.anulado_at)} — ${a.origen} #${a.id} — ${fmtBs(a.monto)} — motivo: ${a.motivo} — anuló: ${a.anulado_por}`
        );
      }
      doc.moveDown();
    }

    // 6. Pie de página + firmas (solo última página)
    const paginas = doc.bufferedPageRange();
    const generadoEl = fmtFecha(hoy);
    for (let i = 0; i < paginas.count; i++) {
      doc.switchToPage(paginas.start + i);
      const yPie = doc.page.height - doc.page.margins.bottom + 10;
      doc
        .fontSize(8)
        .fillColor('#666')
        .text(`Generado el ${generadoEl} por ${exportadoPor} — página ${i + 1} de ${paginas.count}`, MARGEN, yPie, {
          width: doc.page.width - MARGEN * 2,
          align: 'center',
        })
        .fillColor('black');

      if (i === paginas.count - 1) {
        const yFirmas = yPie - 40;
        doc.fontSize(9);
        doc.text('_______________________', MARGEN, yFirmas);
        doc.text('Recepción', MARGEN, yFirmas + 12);
        doc.text('_______________________', doc.page.width - MARGEN - 200, yFirmas);
        doc.text('Administración', doc.page.width - MARGEN - 200, yFirmas + 12);
      }
    }

    doc.end();
  });
}
