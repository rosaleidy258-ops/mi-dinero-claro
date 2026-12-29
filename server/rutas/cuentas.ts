import { Categoria, Cuenta } from '../../shared/esquemas.ts';
import { comparar } from '../../shared/dinero.ts';
import type { App, Contexto } from '../app.ts';
import { filas, una } from '../db.ts';
import { campo, conflicto, noEncontrado } from '../errores.ts';
import { exigir } from '../seguridad.ts';
import { posicion } from '../servicios/analisis.ts';
import { perfilDe, verificarCupo } from '../servicios/dominio.ts';
import { idDe } from './util.ts';

export function rutasCuentas(app: App, { bd }: Contexto): void {
  app.get('/cuentas', async (req) => {
    const { userId } = exigir(req);
    return bd.usuario(userId, async (tx) => ({
      cuentas: await filas(tx, `SELECT c.id,c.nombre,c.tipo,c.institucion,c.moneda,c.saldo_inicial,c.limite_credito,c.incluir_disponible,c.archivada,s.saldo,s.apartado
        FROM cuentas c JOIN saldos_cuentas s ON s.cuenta_id=c.id ORDER BY c.archivada, array_position(ARRAY['efectivo','banco','ahorro','tarjeta'],c.tipo), c.creado_en`),
      posicion: await posicion(tx, userId),
    }));
  });
  app.post('/cuentas', async (req, res) => {
    const { userId } = exigir(req);
    const d = Cuenta.parse(req.body);
    const r = await bd.usuario(userId, async (tx) => {
      await verificarCupo(tx, userId, 'cuentas', 'cuentas');
      const { moneda } = await perfilDe(tx, userId);
      return una(tx, 'INSERT INTO cuentas (user_id,nombre,tipo,institucion,moneda,saldo_inicial,limite_credito,incluir_disponible) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
        [userId, d.nombre, d.tipo, d.institucion, moneda, d.saldo_inicial, d.limite_credito, d.incluir_disponible]);
    });
    return res.status(201).send(r);
  });
  app.put('/cuentas/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), d = Cuenta.parse(req.body);
    return bd.usuario(userId, async (tx) => {
      const c = await una<{ tipo: string }>(tx, 'SELECT tipo FROM cuentas WHERE id=$1 FOR UPDATE', [id]);
      if (!c) throw noEncontrado('Esa cuenta');
      if ((c.tipo === 'tarjeta') !== (d.tipo === 'tarjeta')) throw campo('tipo', 'Una tarjeta de crédito no puede convertirse en otro tipo de cuenta, ni al revés');
      await tx.query('UPDATE cuentas SET nombre=$2,tipo=$3,institucion=$4,saldo_inicial=$5,limite_credito=$6,incluir_disponible=$7 WHERE id=$1',
        [id, d.nombre, d.tipo, d.institucion, d.saldo_inicial, d.limite_credito, d.incluir_disponible]);
      return { ok: true };
    });
  });
  app.post('/cuentas/:id/archivar', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req);
    return bd.usuario(userId, async (tx) => {
      const c = await una<{ archivada: boolean }>(tx, 'SELECT archivada FROM cuentas WHERE id=$1 FOR UPDATE', [id]);
      if (!c) throw noEncontrado('Esa cuenta');
      if (c.archivada) await verificarCupo(tx, userId, 'cuentas', 'cuentas');
      else {
        const s = (await una<{ saldo: string; apartado: string }>(tx, 'SELECT saldo,apartado FROM saldos_cuentas WHERE cuenta_id=$1', [id]))!;
        // Archivar con saldo haría desaparecer dinero de los totales.
        if (comparar(s.saldo, '0') !== 0) throw conflicto('cuenta_con_saldo', 'Deja la cuenta en cero antes de archivarla: transfiere el saldo a otra cuenta.');
        if (await una(tx, 'SELECT 1 FROM metas_ahorro WHERE cuenta_id=$1', [id])) throw conflicto('cuenta_con_metas', 'Hay metas de ahorro en esta cuenta. Cámbialas de cuenta primero.');
      }
      await tx.query('UPDATE cuentas SET archivada = NOT archivada WHERE id=$1', [id]);
      return { ok: true };
    });
  });
  app.delete('/cuentas/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req);
    return bd.usuario(userId, async (tx) => {
      if (!(await una(tx, 'SELECT 1 FROM cuentas WHERE id=$1 FOR UPDATE', [id]))) throw noEncontrado('Esa cuenta');
      const uso = await una<{ x: boolean }>(tx, `SELECT EXISTS(SELECT 1 FROM asientos WHERE cuenta_id=$1 OR contraparte_id=$1) OR EXISTS(SELECT 1 FROM metas_ahorro WHERE cuenta_id=$1) x`, [id]);
      if (uso!.x) throw conflicto('cuenta_en_uso', 'Esta cuenta tiene movimientos o metas. Para conservar tu historial, archívala en lugar de eliminarla.');
      await tx.query('UPDATE recordatorios SET cuenta_id=NULL WHERE cuenta_id=$1', [id]);
      await tx.query('DELETE FROM cuentas WHERE id=$1', [id]);
      return { ok: true };
    });
  });

  app.get('/categorias', async (req) => {
    const { userId } = exigir(req);
    return bd.usuario(userId, (tx) => filas(tx, `SELECT c.id,c.nombre,c.tipo,c.icono,c.clave,c.archivada,(SELECT count(*) FROM asientos a WHERE a.categoria_id=c.id) usos FROM categorias c ORDER BY c.archivada, c.tipo DESC, c.nombre`));
  });
  app.post('/categorias', async (req, res) => {
    const { userId } = exigir(req);
    const d = Categoria.parse(req.body);
    return res.status(201).send(await bd.usuario(userId, (tx) => una(tx, 'INSERT INTO categorias (user_id,nombre,tipo,icono) VALUES ($1,$2,$3,$4) RETURNING id', [userId, d.nombre, d.tipo, d.icono])));
  });
  app.put('/categorias/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), d = Categoria.parse(req.body);
    return bd.usuario(userId, async (tx) => {
      const c = await una<{ tipo: string }>(tx, 'SELECT tipo FROM categorias WHERE id=$1', [id]);
      if (!c) throw noEncontrado('Esa categoría');
      if (c.tipo !== d.tipo) throw campo('tipo', 'El tipo de una categoría no se puede cambiar');
      await tx.query('UPDATE categorias SET nombre=$2, icono=$3 WHERE id=$1', [id, d.nombre, d.icono]);
      return { ok: true };
    });
  });
  /** Elimina si nunca se usó; si tiene historial, la archiva para que los reportes sigan intactos. */
  app.delete('/categorias/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req);
    return bd.usuario(userId, async (tx) => {
      const c = await una<{ clave: string | null; archivada: boolean }>(tx, 'SELECT clave,archivada FROM categorias WHERE id=$1 FOR UPDATE', [id]);
      if (!c) throw noEncontrado('Esa categoría');
      if (c.clave) throw conflicto('categoria_sistema', 'Esta categoría se usa para los intereses de tus deudas: puedes renombrarla, pero no eliminarla.');
      if (c.archivada) { await tx.query('UPDATE categorias SET archivada=false WHERE id=$1', [id]); return { resultado: 'restaurada' }; }
      const usada = (await una<{ x: boolean }>(tx, 'SELECT EXISTS(SELECT 1 FROM transacciones WHERE categoria_id=$1) OR EXISTS(SELECT 1 FROM recordatorios WHERE categoria_id=$1) x', [id]))!.x;
      await tx.query(usada ? 'UPDATE categorias SET archivada=true WHERE id=$1' : 'DELETE FROM categorias WHERE id=$1', [id]);
      return { resultado: usada ? 'archivada' : 'eliminada' };
    });
  });
}
