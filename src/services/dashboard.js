const repo = require('./repo');

// La tasa de interés moratorio mensual (%) es de cada inmobiliaria (services/parametros.js).
const parametros = require('./parametros');
const DIA_MS = 1000 * 60 * 60 * 24;

function diasEntre(fechaISO) {
  const hoy = new Date();
  const fecha = new Date(fechaISO);
  return Math.round((fecha.getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24));
}

async function contratosProximosAVencer(diasMin = 0, diasMax = 90) {
  const detallados = await repo.contratosDetallados();
  return detallados
    .filter(c => c.estado === 'Vigente')
    .map(c => ({ ...c, dias_restantes: diasEntre(c.fecha_fin) }))
    .filter(c => c.dias_restantes >= diasMin && c.dias_restantes <= diasMax)
    .sort((a, b) => a.dias_restantes - b.dias_restantes);
}

async function arrendatariosEnMora() {
  const [pagos, par] = await Promise.all([repo.pagosDetallados(), parametros.cargar()]);
  return pagos
    .filter(p => p.estado === 'En mora')
    .sort((a, b) => (b.dias_mora || 0) - (a.dias_mora || 0))
    .map(p => {
      // Interés con la tasa de cada mes de atraso (Parámetros).
      const interes_mora = parametros.interesMora(par, p.valor, p.mora_desde, p.dias_mora);
      return { ...p, pago_id: p.id, interes_mora, total_mora: p.valor + interes_mora };
    });
}

async function incrementosPendientes() {
  const incs = await repo.incrementosDetallados();
  return incs
    .filter(i => Number(i.aplicado) === 0)
    .sort((a, b) => new Date(a.fecha) - new Date(b.fecha))
    .map(i => {
      // La carta al arrendatario debe enviarse con un mes (30 días) de anticipación.
      const limite = new Date(new Date(i.fecha).getTime() - 30 * DIA_MS);
      const dias_para_enviar = Math.round((limite.getTime() - Date.now()) / DIA_MS);
      return { ...i, fecha_limite_carta: limite.toISOString().slice(0, 10), dias_para_enviar };
    });
}

async function resumen() {
  const [props, arrs, inms, contratos] = await Promise.all([
    repo.propietarios.all(), repo.arrendatarios.all(), repo.inmuebles.all(), repo.contratos.all(),
  ]);
  return {
    propietarios: props.length,
    arrendatarios: arrs.length,
    inmuebles: inms.length,
    contratos_vigentes: contratos.filter(c => c.estado === 'Vigente').length,
  };
}

module.exports = {
  contratosProximosAVencer, arrendatariosEnMora, incrementosPendientes, resumen };
