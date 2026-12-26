-- ============================================================================
-- 16_recibos_reporte.sql — Monto, folio y estatus de cada recibo.
--
-- El reporte «Pólizas pendientes» del portal de la aseguradora trae, de cada
-- recibo sin pagar, su monto, su folio y su estatus. El importador de app.js
-- (sección 20) los enseñaba antes de guardar y ahí se perdían. Aquí se
-- guardan, para que salgan en Cobranza, en «Mi día» y en el mensaje de cobro:
-- «el recibo de tu seguro de auto por $1,541.67 vence mañana».
--
-- Las fechas de los recibos siguen SIN guardarse: `fecha_recibo` es la que
-- calcula app.js, la misma clave de `recibos_pagados`. Y una fila aquí no
-- dice si el recibo está pagado; eso sigue en `recibos_pagados`. Un recibo
-- que se paga deja de venir en el reporte, y su fila se queda con lo último
-- que dijo la aseguradora: el monto de un recibo no cambia por pagarlo.
--
-- Se corre DESPUÉS de 15_recibos.sql. Idempotente.
-- ============================================================================


create table if not exists public.recibos_reporte (
  id              uuid primary key default gen_random_uuid(),
  poliza_id       uuid not null references public.polizas (id) on delete cascade,
  fecha_recibo    date not null,
  folio           text,
  monto           numeric(14,2),
  -- La del reporte. Sin ella no se guarda el monto: un recibo en dólares no
  -- puede salir en el mensaje como si fuera en pesos.
  moneda          text,
  estatus         text,
  -- La fecha del reporte de donde salió la fila. app.js no deja que un
  -- reporte más viejo pise lo que guardó uno más nuevo.
  fecha_reporte   timestamptz not null,
  -- Quién la guardó por última vez. Lo pone el trigger de abajo, no el
  -- navegador.
  registrado_por  uuid references public.usuarios (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint recibos_reporte_uq unique (poliza_id, fecha_recibo),
  constraint recibos_reporte_moneda_ck check (moneda in ('MXN', 'USD', 'UDI')),
  constraint recibos_reporte_monto_ck check (monto is null or (monto >= 0 and moneda is not null)),
  -- Lo que llega de un archivo, con tope: un folio de GNP mide unos 15
  -- caracteres y un estatus, dos o tres palabras.
  constraint recibos_reporte_largo_ck check (char_length(folio) <= 60 and char_length(estatus) <= 80)
);

comment on table public.recibos_reporte is
  'Lo que dijo la aseguradora de cada recibo en su reporte de pendientes: monto, '
  'folio y estatus. La fecha es la que calcula app.js; el pagado va en recibos_pagados.';


-- ---------------------------------------------------------------------------
-- Quién y cuándo, siempre desde la base
--
-- El reporte se vuelve a subir cada tanto y la fila se actualiza (upsert), a
-- veces por otra persona: el agente la crea y el Director sube el reporte
-- del equipo la semana siguiente. Un `default` solo cuenta al insertar, y una
-- policy no puede comparar con el valor anterior; por eso lo pone un trigger
-- en los dos casos, y lo que mande el navegador en esa columna no cuenta.
-- ---------------------------------------------------------------------------
create or replace function public.trg_recibos_reporte_autor()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.registrado_por := public.mi_usuario_id();
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists recibos_reporte_autor on public.recibos_reporte;
create trigger recibos_reporte_autor
  before insert or update on public.recibos_reporte
  for each row execute function public.trg_recibos_reporte_autor();


-- ---------------------------------------------------------------------------
-- RLS: el mismo criterio que recibos_pagados
--
-- Quien ve la póliza ve y guarda lo de sus recibos: el agente los de sus
-- pólizas, el Director los de su equipo (el importador funciona en los dos
-- paneles). El `exists` pasa por el RLS de `polizas`, así que quién ve qué se
-- decide en un solo sitio. Sin DELETE: la app no borra estas filas, y se van
-- solas con la póliza (`on delete cascade`).
-- ---------------------------------------------------------------------------
alter table public.recibos_reporte enable row level security;

drop policy if exists recibos_reporte_select on public.recibos_reporte;
create policy recibos_reporte_select on public.recibos_reporte
  for select to authenticated
  using (exists (select 1 from public.polizas p
                  where p.id = recibos_reporte.poliza_id));

drop policy if exists recibos_reporte_insert on public.recibos_reporte;
create policy recibos_reporte_insert on public.recibos_reporte
  for insert to authenticated
  with check (exists (select 1 from public.polizas p
                       where p.id = recibos_reporte.poliza_id));

-- El upsert del importador es `insert … on conflict do update`: con la fila
-- ya guardada, pasa por esta policy. El `with check` impide moverla a la
-- póliza de otro.
drop policy if exists recibos_reporte_update on public.recibos_reporte;
create policy recibos_reporte_update on public.recibos_reporte
  for update to authenticated
  using (exists (select 1 from public.polizas p
                  where p.id = recibos_reporte.poliza_id))
  with check (exists (select 1 from public.polizas p
                       where p.id = recibos_reporte.poliza_id));

grant select, insert, update on public.recibos_reporte to authenticated;
-- Sin sesión no hay nada que ver aquí. Igual que en recibos_pagados: sin el
-- permiso, la API contesta «denegado» y no una lista vacía, que desde fuera
-- no se distingue de una tabla sin filas.
revoke all on public.recibos_reporte from anon;


-- Verificación rápida:
--   select count(*) from public.recibos_reporte;      -- 0 recién creada
