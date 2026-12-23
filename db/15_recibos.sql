-- ============================================================================
-- 15_recibos.sql — Recibos y cobranza.
--
-- Las fechas de los recibos NO se guardan: se calculan en app.js a partir de
-- `fecha_vencimiento` y `forma_pago` (mensual, trimestral o semestral; la
-- anual no tiene más recibo que la renovación). Lo que no se puede calcular
-- es si un recibo ya se pagó, y eso es lo único que se guarda aquí: una fila
-- por recibo marcado como pagado. Un recibo sin fila está pendiente.
--
-- Mientras no haya un reporte de recibos pendientes de la aseguradora, el
-- «pagado» se marca a mano. Para que eso no se vuelva trabajo de más,
-- `cobro_automatico` saca de la lista las pólizas que se cobran solas con
-- cargo a tarjeta o cuenta: se marca una vez por póliza, no un recibo al mes.
--
-- Se corre DESPUÉS de 14_ramo_mascotas.sql. Idempotente.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1 · Cargo automático en la póliza
--
-- Lo cambia quien ya puede cambiar la póliza: el agente las suyas y el
-- Director las de su equipo (la excepción de la importación, 05_rls.sql).
-- ---------------------------------------------------------------------------
alter table public.polizas
  add column if not exists cobro_automatico boolean not null default false;

comment on column public.polizas.cobro_automatico is
  'Se cobra sola, con cargo automático a tarjeta o cuenta. Sus recibos no salen '
  'en Cobranza: nadie tiene que recordarlos ni marcarlos como pagados.';


-- ---------------------------------------------------------------------------
-- 2 · Recibos pagados
--
-- `fecha_recibo` es la fecha que calcula app.js para ese recibo; con la póliza
-- lo identifica, y por eso el par es único: marcarlo dos veces no deja dos
-- filas. `registrado_por` lo pone la base con la sesión, no el navegador.
-- ---------------------------------------------------------------------------
create table if not exists public.recibos_pagados (
  id              uuid primary key default gen_random_uuid(),
  poliza_id       uuid not null references public.polizas (id) on delete cascade,
  fecha_recibo    date not null,
  registrado_por  uuid default public.mi_usuario_id()
                    references public.usuarios (id) on delete set null,
  created_at      timestamptz not null default now(),

  constraint recibos_pagados_uq unique (poliza_id, fecha_recibo)
);

alter table public.recibos_pagados enable row level security;

-- Quien ve la póliza ve sus recibos y puede marcarlos y desmarcarlos: el
-- agente los de sus pólizas, el Director los de su equipo. El `exists` pasa
-- por el RLS de `polizas`, así que quién ve qué se decide en un solo sitio y
-- aquí no se repite. Marcar «pagado» no es un contacto con el cliente: por
-- eso el Director sí puede, a diferencia de `actividad`.
drop policy if exists recibos_pagados_select on public.recibos_pagados;
create policy recibos_pagados_select on public.recibos_pagados
  for select to authenticated
  using (exists (select 1 from public.polizas p
                  where p.id = recibos_pagados.poliza_id));

drop policy if exists recibos_pagados_insert on public.recibos_pagados;
create policy recibos_pagados_insert on public.recibos_pagados
  for insert to authenticated
  with check (registrado_por = public.mi_usuario_id()
              and exists (select 1 from public.polizas p
                           where p.id = recibos_pagados.poliza_id));

drop policy if exists recibos_pagados_delete on public.recibos_pagados;
create policy recibos_pagados_delete on public.recibos_pagados
  for delete to authenticated
  using (exists (select 1 from public.polizas p
                  where p.id = recibos_pagados.poliza_id));

grant select, insert, delete on public.recibos_pagados to authenticated;
-- Sin sesión no hay nada que ver aquí. El RLS ya lo impide; quitarle además
-- el permiso hace que la API conteste «denegado» en vez de una lista vacía,
-- que desde fuera no se distingue de una tabla sin filas.
revoke all on public.recibos_pagados from anon;


-- ---------------------------------------------------------------------------
-- 3 · `cobro_automatico` en v_polizas_detalle
--
-- Al final de la lista de columnas: `create or replace view` no deja
-- insertarlas en medio ni reordenarlas. Ver la nota en 08_apariencia.sql.
-- ---------------------------------------------------------------------------
create or replace view public.v_polizas_detalle
with (security_invoker = on) as
select p.id,
       p.cliente_id,
       c.nombre                                   as cliente_nombre,
       c.telefono                                 as cliente_telefono,
       p.agente_id,
       u.nombre                                   as agente_nombre,
       p.aseguradora,
       p.ramo,
       p.numero_poliza,
       p.prima_anual,
       p.comision_pct,
       round(p.prima_anual * coalesce(p.comision_pct, 0) / 100, 2) as comision_estimada,
       p.fecha_inicio,
       p.fecha_vencimiento,
       (p.fecha_vencimiento - current_date)       as dias_para_vencer,
       p.estatus,
       p.forma_pago,
       (select max(ac.fecha) from public.actividad ac
         where ac.cliente_id = p.cliente_id)      as ultimo_contacto,
       p.created_at,
       p.cobro_automatico
  from public.polizas p
  join public.clientes c on c.id = p.cliente_id
  join public.usuarios u on u.id = p.agente_id;

grant select on public.v_polizas_detalle to authenticated;


-- Verificación rápida:
--   select count(*) from public.recibos_pagados;      -- 0 recién creada
--   select numero_poliza, forma_pago, cobro_automatico
--     from public.v_polizas_detalle limit 5;
