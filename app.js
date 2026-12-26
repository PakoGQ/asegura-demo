/* ==========================================================================
   app.js — Lógica del sitio público.

   Todo vive en un archivo y sin build step, como el proyecto de referencia
   del que se portó la arquitectura.

   El login va por Supabase Auth desde el día uno: no hay credenciales
   escritas en este archivo ni en ningún otro del repositorio.
   ========================================================================== */

/* ===========================================================================
   1. Catálogos — espejo de los CHECK de db/. Si cambia uno, cambia el otro.
   =========================================================================== */
/* `frase` es cómo se nombra el ramo en un mensaje al cliente («tu seguro de
   auto vence el…»): `label` no sirve ahí, porque «tu póliza de empresarial» o
   «de fianzas» no es español. Si a un ramo nuevo le falta, el recordatorio de
   renovación la arma con el label. */
const RAMOS = {
  auto:           { label: 'Auto',            icono: 'fa-car',            color: '#fe6031', frase: 'tu seguro de auto' },
  vida:           { label: 'Vida',            icono: 'fa-heart-pulse',    color: '#1f6f8b', frase: 'tu seguro de vida' },
  gastos_medicos: { label: 'Gastos Médicos',  icono: 'fa-kit-medical',    color: '#2e9e7e', frase: 'tu seguro de gastos médicos' },
  hogar:          { label: 'Hogar',           icono: 'fa-house-chimney',  color: '#7c5cbf', frase: 'tu seguro de hogar' },
  empresarial:    { label: 'Empresarial',     icono: 'fa-building',       color: '#00224f', frase: 'tu seguro empresarial' },
  educativo:      { label: 'Educativo',       icono: 'fa-graduation-cap', color: '#d9a520', frase: 'tu seguro educativo' },
  fianzas:        { label: 'Fianzas',         icono: 'fa-file-signature', color: '#9c6644', frase: 'tu fianza' },
  /* [VAXTI] Ahorro y retiro NO son seguros, y entran a propósito (1-sep-2026).
     El logo dice «Asesores Financieros» y el Director ya vende PPR, Trasciende
     y Dotales en su propia comunicación. Un directorio que solo ofrece siete
     ramos de seguro deja fuera la mitad de lo que su equipo coloca. Cierra la
     §18 de CLAUDE.md, que llevaba abierta desde el 28-jul-2026. */
  ahorro:         { label: 'Ahorro e inversión', icono: 'fa-piggy-bank',   color: '#7a9e1f', frase: 'tu plan de ahorro' },
  retiro:         { label: 'Retiro (PPR)',     icono: 'fa-umbrella-beach', color: '#a34a86', frase: 'tu plan de retiro' },
  /* [VAXTI] Mascotas entra el 2-sep-2026: el sitio propio del Director,
     asesoresvaxti.com, ya lo anuncia («protección integral para autos y
     mascotas») y nuestro catálogo no lo tenía. Mismo caso que ahorro y retiro:
     el sitio iba por detrás de lo que el equipo ya vende. */
  mascotas:       { label: 'Mascotas',         icono: 'fa-paw',            color: '#00a3c4', frase: 'tu seguro de mascotas' },
};

const MODALIDADES = {
  oficina:      { label: 'En oficina',    icono: 'fa-briefcase' },
  domicilio:    { label: 'A domicilio',   icono: 'fa-house' },
  videollamada: { label: 'Videollamada',  icono: 'fa-video' },
  cafe:         { label: 'En un café',    icono: 'fa-mug-hot' },
};

/* Estado global del sitio */
let AGENTES = [];
let UBICACION_CLIENTE = null;   // {lat, lng} — solo en memoria, nunca se guarda

/* ===========================================================================
   2. Utilidades
   =========================================================================== */
const $  = (s, c) => (c || document).querySelector(s);
const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));

/* Escapa todo lo que venga de la base antes de meterlo en innerHTML. */
function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function showToast(msg, tipo) {
  const cont = $('#toastContainer');
  if (!cont) { console.log(msg); return; }
  const el = document.createElement('div');
  // El CSS portado define .toast.info / .toast.error / .toast.success,
  // sin prefijo. Con `toast-info` el borde de color nunca se pintaba.
  el.className = 'toast ' + (tipo || 'info');
  el.innerHTML = `<i class="fas fa-${tipo === 'error' ? 'circle-exclamation' : 'circle-check'}"></i> ${esc(msg)}`;
  cont.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 400); }, 3200);
}

// La clase es `open`, no `active`: así la nombra el CSS heredado, que la usa en
// dos reglas — `.modal-overlay.open` (opacity y pointer-events) y
// `.modal-overlay.open .modal` (la transición del panel). Con `active` el modal
// recibía la clase y se quedaba en opacity:0 y pointer-events:none, o sea
// invisible y sin recibir clics: el botón "no hacía nada".
function openModal(id)  { const m = $('#' + id); if (m) m.classList.add('open'); }
function closeModal(id) { const m = $('#' + id); if (m) m.classList.remove('open'); }

function togglePassword(btn) {
  const input = btn.parentElement.querySelector('input');
  const icono = btn.querySelector('i');
  const oculto = input.type === 'password';
  input.type = oculto ? 'text' : 'password';
  icono.className = oculto ? 'fas fa-eye-slash' : 'fas fa-eye';
}

/* La fecha de HOY en la zona del usuario.

   `new Date().toISOString()` convierte a UTC primero: en México (UTC-6) toda
   hora a partir de las 18:00 devuelve el día siguiente. Con eso, «Citas de hoy»
   mostraba las de mañana y la rejilla de disponibilidad deshabilitaba el día en
   curso por creerlo pasado. Se comprobó a las 18:13 del 29-jul: toISOString
   decía 2026-07-30.

   Todo lo que compare contra un `date` de Postgres —que no tiene zona— tiene
   que pasar por aquí. */
function fechaISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const hoyISO = () => fechaISO(new Date());

/* wa.me pide el número completo, con la lada del país y sin «+». En México
   la gente escribe los 10 dígitos —el formulario de cita lo sugiere así,
   «33 1234 5678»—, y sin el 52 delante WhatsApp toma los primeros dígitos
   como lada de país: «33» es Francia y «32», Bélgica. El chat no abre, o
   abre con el número de un desconocido en otro país. Lo mismo con lo que
   llegue del Excel de la cartera. El «1» que llevaban los celulares
   (+52 1 33…) ya no se marca: se quita. */
const telWA = (tel) => {
  const num = String(tel || '').replace(/\D/g, '');
  if (num.length === 10) return '52' + num;
  if (num.length === 13 && num.startsWith('521')) return '52' + num.slice(3);
  return num;
};

const waLink = (tel, texto) => {
  const num = telWA(tel);
  return num ? `https://wa.me/${num}${texto ? '?text=' + encodeURIComponent(texto) : ''}` : null;
};

const estrellas = (n) => {
  const llenas = Math.round(Number(n) || 0);
  return '★'.repeat(llenas) + '☆'.repeat(5 - llenas);
};

/* Distintivo de agenda: lo comparten la galería de la portada y el directorio.
   Una sola función para que los dos digan lo mismo, con el mismo color y en
   la misma esquina; antes cada pantalla lo pintaba a su manera («Disponible»
   contra «Disponible hoy», pastilla clara contra línea gris). */
const estadoAgenda = (a, sobreFoto = true) => {
  const clases = ['estado-agenda', a.disponible ? 'libre' : 'ocupada'];
  if (sobreFoto) clases.splice(1, 0, 'estado-agenda--sobrefoto');
  return `<span class="${clases.join(' ')}">
    <span class="gal-dot"></span>${a.disponible ? 'Disponible hoy' : 'Agenda ocupada'}
  </span>`;
};

/* Distancia en km entre dos coordenadas (Haversine).
   Se calcula en el navegador: la ubicación del cliente no toca la base. */
function distanciaKm(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => v === null || v === undefined)) return null;
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* ===========================================================================
   3. Datos — Supabase con respaldo demo
   =========================================================================== */

/* Los mismos cuatro agentes de db/99_seed_demo.sql, para que la página se vea
   igual con o sin base conectada. */
const AGENTES_DEMO = [
  {
    id: 'demo-1', slug: 'ana-ramirez', nombre: 'Ana Ramírez',
    foto: 'https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Especialista en Gastos Médicos Mayores',
    descripcion: 'Doce años ayudando a familias a entender qué cubre realmente su póliza. Me especializo en gastos médicos y vida; explico sin tecnicismos y acompaño el trámite completo cuando hay siniestro.',
    cedula: 'A1-448210', anios_experiencia: 12, ciudad: 'Guadalajara', zona: 'Providencia',
    lat: 20.71, lng: -103.39, whatsapp: '523310000002',
    ramos: ['gastos_medicos', 'vida', 'auto', 'hogar'],
    especialidades: ['gastos_medicos', 'vida'],
    modalidades: ['oficina', 'domicilio', 'videollamada'],
    idiomas: ['Español', 'Inglés'],
    disponible: true, verificado: true, es_destacado: true, top10: true, es_nuevo: false,
    calificacion: 4.67, num_resenas: 3, num_citas: 148,
  },
  {
    id: 'demo-2', slug: 'luis-torres', nombre: 'Luis Torres',
    foto: 'https://images.unsplash.com/photo-1560250097-0b93528c311a?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Autos y flotillas empresariales',
    descripcion: 'Atiendo principalmente autos y flotillas. Si tienes más de tres unidades, casi siempre hay una mejor forma de asegurarlas de la que ya tienes contratada.',
    cedula: 'A2-119874', anios_experiencia: 7, ciudad: 'Guadalajara', zona: 'Chapultepec',
    lat: 20.68, lng: -103.37, whatsapp: '523310000003',
    ramos: ['auto', 'empresarial', 'hogar'],
    especialidades: ['auto', 'empresarial'],
    modalidades: ['oficina', 'domicilio'],
    idiomas: ['Español'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.5, num_resenas: 2, num_citas: 96,
  },
  {
    id: 'demo-3', slug: 'sofia-beltran', nombre: 'Sofía Beltrán',
    foto: 'https://images.unsplash.com/photo-1580489944761-15a19d654956?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Seguros empresariales y fianzas',
    descripcion: 'Quince años en el ramo empresarial. Trabajo con constructoras y transportistas: responsabilidad civil, fianzas de cumplimiento y coberturas de flotilla.',
    cedula: 'A1-772305', anios_experiencia: 15, ciudad: 'Zapopan', zona: 'Andares',
    lat: 20.71, lng: -103.416, whatsapp: '523310000004',
    ramos: ['empresarial', 'fianzas', 'auto', 'gastos_medicos'],
    especialidades: ['empresarial', 'fianzas'],
    modalidades: ['oficina', 'videollamada'],
    idiomas: ['Español', 'Inglés'],
    disponible: false, verificado: true, es_destacado: true, top10: false, es_nuevo: false,
    calificacion: 5.0, num_resenas: 1, num_citas: 203,
  },
  {
    id: 'demo-4', slug: 'miguel-aguirre', nombre: 'Miguel Aguirre',
    foto: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Vida y ahorro educativo',
    descripcion: 'Me enfoco en planes de vida y ahorro para la universidad de los hijos. Explico los números completos, incluyendo lo que no conviene.',
    cedula: 'A1-905611', anios_experiencia: 3, ciudad: 'Tlaquepaque', zona: 'Tlaquepaque',
    lat: 20.64, lng: -103.312, whatsapp: '523310000005',
    ramos: ['vida', 'educativo', 'gastos_medicos'],
    especialidades: ['vida', 'educativo'],
    modalidades: ['oficina', 'domicilio', 'videollamada', 'cafe'],
    idiomas: ['Español'],
    disponible: true, verificado: false, es_destacado: false, top10: false, es_nuevo: true,
    calificacion: 5.0, num_resenas: 1, num_citas: 21,
  },
  {
    id: 'demo-5', slug: 'carolina-vega', nombre: 'Carolina Vega',
    foto: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Vida, ahorro y retiro',
    descripcion: 'Trabajo planes de vida con componente de ahorro. Me tomo dos sesiones antes de proponer nada: primero entender en qué gastas, luego cuánto puedes apartar sin que te duela.',
    cedula: 'A1-512044', anios_experiencia: 9, ciudad: 'Guadalajara', zona: 'Providencia',
    lat: 20.706, lng: -103.384, whatsapp: '523310000006',
    ramos: ['vida', 'educativo', 'gastos_medicos'],
    especialidades: ['vida', 'educativo'],
    modalidades: ['oficina', 'videollamada'],
    idiomas: ['Español', 'Inglés'],
    disponible: true, verificado: true, es_destacado: true, top10: true, es_nuevo: false,
    calificacion: 4.75, num_resenas: 4, num_citas: 127,
  },
  {
    id: 'demo-6', slug: 'ricardo-ibarra', nombre: 'Ricardo Ibarra',
    foto: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Auto y hogar para familias',
    descripcion: 'Autos y casa, que es lo que casi todos necesitan primero. Contesto WhatsApp el mismo día y te acompaño si chocas, aunque sea domingo.',
    cedula: 'A2-238190', anios_experiencia: 6, ciudad: 'Zapopan', zona: 'Zapopan',
    lat: 20.7284, lng: -103.3968, whatsapp: '523310000007',
    ramos: ['auto', 'hogar', 'vida'],
    especialidades: ['auto', 'hogar'],
    modalidades: ['oficina', 'domicilio', 'videollamada'],
    idiomas: ['Español'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.67, num_resenas: 3, num_citas: 84,
  },
  {
    id: 'demo-7', slug: 'mariana-cordero', nombre: 'Mariana Cordero',
    foto: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Gastos médicos y seguros de vida',
    descripcion: 'Me especializo en gastos médicos mayores para personas con preexistencias, que es donde más gente se queda fuera. Reviso caso por caso qué aseguradora acepta qué.',
    cedula: 'A1-667320', anios_experiencia: 11, ciudad: 'Guadalajara', zona: 'Centro',
    lat: 20.6817, lng: -103.3435, whatsapp: '523310000008',
    ramos: ['gastos_medicos', 'vida', 'hogar'],
    especialidades: ['gastos_medicos', 'vida'],
    modalidades: ['oficina', 'domicilio', 'videollamada'],
    idiomas: ['Español', 'Inglés'],
    disponible: true, verificado: true, es_destacado: true, top10: false, es_nuevo: false,
    calificacion: 4.75, num_resenas: 4, num_citas: 156,
  },
  {
    id: 'demo-8', slug: 'diego-salcedo', nombre: 'Diego Salcedo',
    foto: 'https://images.unsplash.com/photo-1531427186611-ecfd6d936c79?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Autos, motos y seguro de vida',
    descripcion: 'Autos y motos, incluyendo lo que casi nadie quiere asegurar: repartidores y motociclistas. También armo coberturas de vida para quien trabaja por su cuenta.',
    cedula: 'A2-401558', anios_experiencia: 5, ciudad: 'Guadalajara', zona: 'Chapultepec',
    lat: 20.674, lng: -103.373, whatsapp: '523310000009',
    ramos: ['auto', 'vida', 'gastos_medicos'],
    especialidades: ['auto', 'vida'],
    modalidades: ['oficina', 'domicilio', 'cafe'],
    idiomas: ['Español'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.5, num_resenas: 2, num_citas: 67,
  },
  {
    id: 'demo-9', slug: 'valeria-ocampo', nombre: 'Valeria Ocampo',
    foto: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Gastos médicos y plan educativo',
    descripcion: 'Atiendo sobre todo a familias jóvenes: el primer seguro de gastos médicos y el plan de la universidad de los niños. Trabajo mucho por videollamada porque sé lo que es tener bebés en casa.',
    cedula: 'A1-780412', anios_experiencia: 8, ciudad: 'Zapopan', zona: 'Andares',
    lat: 20.713, lng: -103.411, whatsapp: '523310000010',
    ramos: ['gastos_medicos', 'educativo', 'vida'],
    especialidades: ['gastos_medicos', 'educativo'],
    modalidades: ['oficina', 'videollamada', 'domicilio'],
    idiomas: ['Español', 'Inglés'],
    disponible: true, verificado: true, es_destacado: false, top10: true, es_nuevo: false,
    calificacion: 5.0, num_resenas: 3, num_citas: 112,
  },
  {
    id: 'demo-10', slug: 'emilio-cardenas', nombre: 'Emilio Cárdenas',
    foto: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Responsabilidad civil y fianzas',
    descripcion: 'Empresarial y fianzas. Trabajo con despachos, constructoras y proveedores de gobierno que necesitan fianza de cumplimiento y no saben por dónde empezar.',
    cedula: 'A1-334907', anios_experiencia: 13, ciudad: 'Guadalajara', zona: 'Providencia',
    lat: 20.716, lng: -103.394, whatsapp: '523310000011',
    ramos: ['empresarial', 'fianzas', 'auto'],
    especialidades: ['empresarial', 'fianzas'],
    modalidades: ['oficina', 'videollamada'],
    idiomas: ['Español', 'Inglés'],
    disponible: true, verificado: true, es_destacado: true, top10: false, es_nuevo: false,
    calificacion: 4.67, num_resenas: 3, num_citas: 98,
  },
  {
    id: 'demo-11', slug: 'paulina-renteria', nombre: 'Paulina Rentería',
    foto: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Vida y protección del hogar',
    descripcion: 'Seguros de vida y de casa habitación. Me gusta el trabajo de revisar pólizas viejas: casi siempre están mal aseguradas, por arriba o por abajo.',
    cedula: 'A2-556183', anios_experiencia: 4, ciudad: 'Zapopan', zona: 'Zapopan',
    lat: 20.7164, lng: -103.3848, whatsapp: '523310000012',
    ramos: ['vida', 'hogar', 'auto'],
    especialidades: ['vida', 'hogar'],
    modalidades: ['oficina', 'domicilio', 'videollamada'],
    idiomas: ['Español'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.5, num_resenas: 2, num_citas: 52,
  },
  {
    id: 'demo-12', slug: 'arturo-lozano', nombre: 'Arturo Lozano',
    foto: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Empresarial, flotillas y patrimonio',
    descripcion: 'Veintiocho años en el ramo. He visto tres crisis y sé qué pólizas aguantan y cuáles no. Atiendo empresas medianas y patrimonios familiares.',
    cedula: 'A1-102776', anios_experiencia: 28, ciudad: 'Guadalajara', zona: 'Centro',
    lat: 20.6807, lng: -103.3535, whatsapp: '523310000013',
    ramos: ['empresarial', 'auto', 'hogar', 'fianzas'],
    especialidades: ['empresarial', 'auto'],
    modalidades: ['oficina', 'domicilio', 'videollamada'],
    idiomas: ['Español', 'Inglés'],
    disponible: true, verificado: true, es_destacado: true, top10: true, es_nuevo: false,
    calificacion: 4.8, num_resenas: 5, num_citas: 312,
  },
  {
    id: 'demo-13', slug: 'sebastian-munoz', nombre: 'Sebastián Muñoz',
    foto: 'https://images.unsplash.com/photo-1552374196-c4e7ffc6e126?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Auto y hogar',
    descripcion: 'Llevo dos años en esto y me tomo el tiempo que otros ya no tienen. Si es tu primer seguro, te explico desde qué significa deducible.',
    cedula: 'A2-889021', anios_experiencia: 2, ciudad: 'Tlaquepaque', zona: 'Tlaquepaque',
    lat: 20.646, lng: -103.308, whatsapp: '523310000014',
    ramos: ['auto', 'hogar'],
    especialidades: ['auto', 'hogar'],
    modalidades: ['oficina', 'domicilio', 'cafe', 'videollamada'],
    idiomas: ['Español'],
    disponible: true, verificado: false, es_destacado: false, top10: false, es_nuevo: true,
    calificacion: 5.0, num_resenas: 1, num_citas: 14,
  },
  {
    id: 'demo-14', slug: 'regina-fuentes', nombre: 'Regina Fuentes',
    foto: 'https://images.unsplash.com/photo-1487412720507-e7ab37603c6f?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Plan educativo y seguro de vida',
    descripcion: 'Planes educativos, sobre todo. Me buscan papás que quieren asegurar la universidad de sus hijos y no saben si les conviene un seguro o una inversión. Les enseño las dos cuentas.',
    cedula: 'A1-445902', anios_experiencia: 6, ciudad: 'Tlajomulco', zona: 'Tlajomulco',
    lat: 20.4786, lng: -103.4413, whatsapp: '523310000015',
    ramos: ['educativo', 'vida', 'gastos_medicos'],
    especialidades: ['educativo', 'vida'],
    modalidades: ['oficina', 'domicilio', 'videollamada'],
    idiomas: ['Español'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.67, num_resenas: 3, num_citas: 61,
  },
  {
    id: 'demo-15', slug: 'oscar-villalobos', nombre: 'Óscar Villalobos',
    foto: 'https://images.unsplash.com/photo-1519345182560-3f2917c472ef?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Flotillas y transporte de carga',
    descripcion: 'Flotillas y transporte de carga. Si mueves mercancía, el seguro de la unidad es la mitad del problema: falta la carga, la responsabilidad civil y el conductor.',
    cedula: 'A2-673140', anios_experiencia: 10, ciudad: 'Zapopan', zona: 'Zapopan',
    lat: 20.7184, lng: -103.3988, whatsapp: '523310000016',
    ramos: ['auto', 'empresarial', 'fianzas'],
    especialidades: ['auto', 'empresarial'],
    modalidades: ['oficina', 'domicilio'],
    idiomas: ['Español'],
    disponible: false, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.5, num_resenas: 2, num_citas: 143,
  },
  {
    id: 'demo-16', slug: 'adriana-solis', nombre: 'Adriana Solís',
    foto: 'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Gastos médicos mayores y vida',
    descripcion: 'Veintidós años en gastos médicos. Conozco los hospitales, a los médicos y los procesos de cada aseguradora. Cuando hay un siniestro grave, eso es lo que hace la diferencia.',
    cedula: 'A1-208855', anios_experiencia: 22, ciudad: 'Guadalajara', zona: 'Providencia',
    lat: 20.717, lng: -103.387, whatsapp: '523310000017',
    ramos: ['gastos_medicos', 'vida', 'educativo'],
    especialidades: ['gastos_medicos', 'vida'],
    modalidades: ['oficina', 'domicilio', 'videollamada'],
    idiomas: ['Español', 'Inglés'],
    disponible: true, verificado: true, es_destacado: true, top10: true, es_nuevo: false,
    calificacion: 4.8, num_resenas: 5, num_citas: 268,
  },
  {
    id: 'demo-17', slug: 'fernanda-cazares', nombre: 'Fernanda Cázares',
    foto: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Seguros para PyME',
    descripcion: 'Empresarial para negocios chicos: la papelería, el restaurante, el consultorio. Coberturas que sí caben en el presupuesto de una empresa de diez personas.',
    cedula: 'A1-591274', anios_experiencia: 9, ciudad: 'Zapopan', zona: 'Andares',
    lat: 20.706, lng: -103.421, whatsapp: '523310000018',
    ramos: ['empresarial', 'gastos_medicos', 'hogar', 'fianzas'],
    especialidades: ['empresarial', 'gastos_medicos'],
    modalidades: ['oficina', 'videollamada', 'domicilio'],
    idiomas: ['Español', 'Inglés'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.67, num_resenas: 3, num_citas: 104,
  },
  {
    id: 'demo-18', slug: 'ximena-robles', nombre: 'Ximena Robles',
    foto: 'https://images.unsplash.com/photo-1580894732444-8ecded7900cd?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Hogar y automóvil',
    descripcion: 'Casa habitación y auto. Me tocó vivir una inundación en 2019 y desde entonces reviso con lupa las coberturas de fenómenos hidrometeorológicos, que casi nadie lee.',
    cedula: 'A2-712638', anios_experiencia: 5, ciudad: 'Guadalajara', zona: 'Centro',
    lat: 20.6717, lng: -103.3415, whatsapp: '523310000019',
    ramos: ['hogar', 'auto', 'vida'],
    especialidades: ['hogar', 'auto'],
    modalidades: ['oficina', 'domicilio', 'cafe'],
    idiomas: ['Español'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.5, num_resenas: 2, num_citas: 48,
  },
  {
    id: 'demo-19', slug: 'alonso-guerra', nombre: 'Alonso Guerra',
    foto: 'https://images.unsplash.com/photo-1584999734482-0361aecad844?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Vida y ahorro para jóvenes profesionistas',
    descripcion: 'Trabajo con gente de mi generación: primer trabajo formal, primer seguro, primeras ganas de ahorrar. Sin discursos de miedo.',
    cedula: 'A2-940517', anios_experiencia: 3, ciudad: 'Guadalajara', zona: 'Chapultepec',
    lat: 20.684, lng: -103.365, whatsapp: '523310000020',
    ramos: ['vida', 'educativo', 'auto'],
    especialidades: ['vida', 'educativo'],
    modalidades: ['cafe', 'videollamada', 'oficina'],
    idiomas: ['Español', 'Inglés'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: true,
    calificacion: 5.0, num_resenas: 2, num_citas: 29,
  },
  {
    id: 'demo-20', slug: 'rodrigo-palomar', nombre: 'Rodrigo Palomar',
    foto: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Fianzas y riesgos empresariales',
    descripcion: 'Diecisiete años en fianzas: cumplimiento, anticipo, vicios ocultos y judiciales. Trabajo con constructoras y con proveedores del sector público.',
    cedula: 'A1-160349', anios_experiencia: 17, ciudad: 'Zapopan', zona: 'Andares',
    lat: 20.704, lng: -103.413, whatsapp: '523310000021',
    ramos: ['fianzas', 'empresarial', 'auto'],
    especialidades: ['fianzas', 'empresarial'],
    modalidades: ['oficina', 'videollamada'],
    idiomas: ['Español', 'Inglés'],
    disponible: true, verificado: true, es_destacado: true, top10: false, es_nuevo: false,
    calificacion: 4.67, num_resenas: 3, num_citas: 176,
  },
  {
    id: 'demo-21', slug: 'daniela-ceballos', nombre: 'Daniela Ceballos',
    foto: 'https://images.unsplash.com/photo-1502685104226-ee32379fefbe?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Auto y casa habitación',
    descripcion: 'Autos y casa. Trabajo mucho con mujeres que compran su primer coche o su primer departamento y no quieren que las traten como si no entendieran.',
    cedula: 'A2-627450', anios_experiencia: 4, ciudad: 'Tlaquepaque', zona: 'Tlaquepaque',
    lat: 20.645, lng: -103.316, whatsapp: '523310000022',
    ramos: ['auto', 'hogar', 'vida'],
    especialidades: ['auto', 'hogar'],
    modalidades: ['oficina', 'domicilio', 'videollamada', 'cafe'],
    idiomas: ['Español'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.67, num_resenas: 3, num_citas: 57,
  },
  {
    id: 'demo-22', slug: 'claudia-mercado', nombre: 'Claudia Mercado',
    foto: 'https://images.unsplash.com/photo-1546961329-78bef0414d7c?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Gastos médicos y hogar',
    descripcion: 'Gastos médicos para familias y adultos mayores, que es donde las pólizas se ponen caras y hay que saber comparar. También aseguro casas.',
    cedula: 'A1-483726', anios_experiencia: 7, ciudad: 'Zapopan', zona: 'Zapopan',
    lat: 20.7244, lng: -103.3858, whatsapp: '523310000023',
    ramos: ['gastos_medicos', 'hogar', 'vida'],
    especialidades: ['gastos_medicos', 'hogar'],
    modalidades: ['oficina', 'domicilio', 'videollamada'],
    idiomas: ['Español'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.67, num_resenas: 3, num_citas: 89,
  },
  {
    id: 'demo-23', slug: 'natalia-esquivel', nombre: 'Natalia Esquivel',
    foto: 'https://images.unsplash.com/photo-1607746882042-944635dfe10e?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Vida y gastos médicos',
    descripcion: 'Vida y gastos médicos. Me interesa mucho la parte de sucesión: que el dinero llegue a quien tiene que llegar, sin pleitos ni trámites eternos.',
    cedula: 'A1-357291', anios_experiencia: 10, ciudad: 'Guadalajara', zona: 'Providencia',
    lat: 20.705, lng: -103.396, whatsapp: '523310000024',
    ramos: ['vida', 'gastos_medicos', 'educativo'],
    especialidades: ['vida', 'gastos_medicos'],
    modalidades: ['oficina', 'videollamada', 'domicilio'],
    idiomas: ['Español', 'Inglés'],
    disponible: true, verificado: true, es_destacado: false, top10: true, es_nuevo: false,
    calificacion: 4.75, num_resenas: 4, num_citas: 131,
  },
  {
    id: 'demo-24', slug: 'renata-aguilar', nombre: 'Renata Aguilar',
    foto: 'https://images.unsplash.com/photo-1554151228-14d9def656e4?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Plan educativo y protección familiar',
    descripcion: 'Planes educativos y seguros de vida para papás jóvenes. Hago la cuenta de cuánto cuesta realmente una carrera dentro de quince años, que es el número que a nadie le gusta ver.',
    cedula: 'A2-802914', anios_experiencia: 5, ciudad: 'Guadalajara', zona: 'Centro',
    lat: 20.6827, lng: -103.3525, whatsapp: '523310000025',
    ramos: ['educativo', 'vida', 'gastos_medicos'],
    especialidades: ['educativo', 'vida'],
    modalidades: ['oficina', 'videollamada', 'domicilio', 'cafe'],
    idiomas: ['Español'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.5, num_resenas: 2, num_citas: 63,
  },
  {
    id: 'demo-25', slug: 'isabel-navarro', nombre: 'Isabel Navarro',
    foto: 'https://images.unsplash.com/photo-1567532939604-b6b5b0db2604?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Auto y seguro de vida',
    descripcion: 'Autos y vida en la zona sur. Vivo en Tlajomulco, así que si hay un siniestro por acá llego en veinte minutos.',
    cedula: 'A2-119503', anios_experiencia: 6, ciudad: 'Tlajomulco', zona: 'Tlajomulco',
    lat: 20.4676, lng: -103.4503, whatsapp: '523310000026',
    ramos: ['auto', 'vida', 'hogar'],
    especialidades: ['auto', 'vida'],
    modalidades: ['oficina', 'domicilio', 'videollamada'],
    idiomas: ['Español'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.5, num_resenas: 2, num_citas: 44,
  },
  {
    id: 'demo-26', slug: 'gabriela-ponce', nombre: 'Gabriela Ponce',
    foto: 'https://images.unsplash.com/photo-1611432579699-484f7990b127?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Hogar, vida y responsabilidad civil',
    descripcion: 'Casa habitación y responsabilidad civil familiar, que es la cobertura más barata y la que menos gente contrata. También seguros de vida.',
    cedula: 'A1-742086', anios_experiencia: 8, ciudad: 'Tlaquepaque', zona: 'Tlaquepaque',
    lat: 20.636, lng: -103.305, whatsapp: '523310000027',
    ramos: ['hogar', 'vida', 'auto'],
    especialidades: ['hogar', 'vida'],
    modalidades: ['oficina', 'domicilio', 'videollamada'],
    idiomas: ['Español'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.67, num_resenas: 3, num_citas: 71,
  },
  {
    id: 'demo-27', slug: 'andres-mora', nombre: 'Andrés Mora',
    foto: 'https://images.unsplash.com/photo-1568602471122-7832951cc4c5?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Auto, flotillas y negocio',
    descripcion: 'Autos particulares y flotillas medianas. Llevo once años y sigo haciendo lo mismo: cotizo con varias aseguradoras y te enseño las tres opciones, no solo la que más me conviene.',
    cedula: 'A2-295640', anios_experiencia: 11, ciudad: 'Zapopan', zona: 'Zapopan',
    lat: 20.7274, lng: -103.3948, whatsapp: '523310000028',
    ramos: ['auto', 'empresarial', 'hogar'],
    especialidades: ['auto', 'empresarial'],
    modalidades: ['oficina', 'domicilio', 'videollamada'],
    idiomas: ['Español'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.67, num_resenas: 3, num_citas: 118,
  },
  {
    id: 'demo-28', slug: 'tomas-bribiesca', nombre: 'Tomás Bribiesca',
    foto: 'https://images.unsplash.com/photo-1595152772835-219674b2a8a6?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Auto y hogar en el Centro',
    descripcion: 'Atiendo el Centro y la zona Olímpica. Autos, casa y lo básico de vida. Voy a donde estés: local, casa o café.',
    cedula: 'A2-508371', anios_experiencia: 3, ciudad: 'Guadalajara', zona: 'Centro',
    lat: 20.6697, lng: -103.3445, whatsapp: '523310000029',
    ramos: ['auto', 'hogar', 'vida'],
    especialidades: ['auto', 'hogar'],
    modalidades: ['domicilio', 'cafe', 'oficina'],
    idiomas: ['Español'],
    disponible: false, verificado: false, es_destacado: false, top10: false, es_nuevo: true,
    calificacion: 4.0, num_resenas: 1, num_citas: 11,
  },
  {
    id: 'demo-29', slug: 'lucia-arriaga', nombre: 'Lucía Arriaga',
    foto: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Gastos médicos internacionales',
    descripcion: 'Gastos médicos con cobertura internacional, para quien viaja o tiene familia fuera. También planes educativos con estudios en el extranjero.',
    cedula: 'A1-863052', anios_experiencia: 14, ciudad: 'Zapopan', zona: 'Andares',
    lat: 20.714, lng: -103.422, whatsapp: '523310000030',
    ramos: ['gastos_medicos', 'educativo', 'vida'],
    especialidades: ['gastos_medicos', 'educativo'],
    modalidades: ['oficina', 'videollamada'],
    idiomas: ['Español', 'Inglés', 'Francés'],
    disponible: true, verificado: true, es_destacado: true, top10: true, es_nuevo: false,
    calificacion: 4.75, num_resenas: 4, num_citas: 187,
  },
  {
    id: 'demo-30', slug: 'javier-zepeda', nombre: 'Javier Zepeda',
    foto: 'https://images.unsplash.com/photo-1633332755192-727a05c4013d?w=600&h=700&fit=crop&crop=faces&auto=format&q=75',
    titulo: 'Empresarial y flotillas corporativas',
    descripcion: 'Riesgos empresariales para empresas medianas: planta, inventario, flotilla y responsabilidad civil, todo en un mismo programa para que no queden huecos entre pólizas.',
    cedula: 'A1-674128', anios_experiencia: 9, ciudad: 'Guadalajara', zona: 'Providencia',
    lat: 20.707, lng: -103.386, whatsapp: '523310000031',
    ramos: ['empresarial', 'auto', 'fianzas', 'hogar'],
    especialidades: ['empresarial', 'auto'],
    modalidades: ['oficina', 'videollamada', 'domicilio'],
    idiomas: ['Español', 'Inglés'],
    disponible: true, verificado: true, es_destacado: false, top10: false, es_nuevo: false,
    calificacion: 4.67, num_resenas: 3, num_citas: 95,
  },
];

/* El sitio público lee a los agentes COMO VISITANTE, haya o no una sesión
   abierta en el navegador.

   `v_agentes_publico` no filtra nada: el filtro lo pone el RLS, y con sesión
   las policies se SUMAN. A un agente le añaden su propia fila y al Director
   todo su equipo, ocultos y suspendidos incluidos. Leyendo con `sbClient`, el
   Director ocultaba a alguien, revisaba el sitio en el mismo navegador y lo
   seguía viendo: parecía que «Ocultar» no había funcionado.

   Este cliente no guarda sesión, no la busca en la URL —en recuperar.html el
   hash trae los tokens del enlace, y son de `sbClient`— y lleva su propia
   `storageKey` para no cruzarse con el de la sesión. Los paneles siguen con
   `sbClient`: ahí sí hace falta el equipo entero. */
let SB_VISITANTE = null;
function sbVisitante() {
  if (!SB_VISITANTE) {
    SB_VISITANTE = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false,
              detectSessionInUrl: false, storageKey: 'vaxti-visitante' },
    });
  }
  return SB_VISITANTE;
}

const enPanel = () => !!($('#pdMain') || $('#paMain'));

/* La misma condición que la policy pública de `agentes` (db/05_rls.sql).
   Las filas que no traen esos campos —las que lee el visitante y las del
   demo— cuentan como publicadas: al visitante solo le llegan esas. */
function estaPublicado(a) {
  return !!a && a.activo !== false && !a.hidden && !a.suspended;
}

async function cargarAgentes() {
  if (!window.sbClient) { AGENTES = AGENTES_DEMO; return AGENTES; }
  try {
    // `orden_publico` primero: es el puesto que el Director fijó a mano desde
    // Apariencia. Quien no tiene puesto va después (`nullsFirst: false`) con el
    // criterio de siempre, así se puede fijar solo la cabecera de la lista y
    // dejar que el resto se acomode solo.
    const { data, error } = await (enPanel() ? sbClient : sbVisitante())
      .from('v_agentes_publico')
      .select('*')
      .order('orden_publico', { ascending: true, nullsFirst: false })
      .order('es_destacado', { ascending: false })
      .order('calificacion', { ascending: false });
    if (error) throw error;
    AGENTES = (data && data.length) ? data : AGENTES_DEMO;
  } catch (e) {
    console.warn('No se pudo leer de Supabase, usando datos demo:', e.message);
    AGENTES = AGENTES_DEMO;
  }
  // Fuera del try: si esto falla no hay que cambiar a los agentes reales por
  // los del demo; solo se queda sin saber el estado de cada uno.
  if ($('#pdMain') && AGENTES !== AGENTES_DEMO) await sumarEstadoAgentes();
  return AGENTES;
}

/* Gestión de agentes necesita saber quién está oculto, suspendido o dado de
   baja, y la vista no lo trae. Se pide a la tabla, que el RLS deja leer al
   Director para todo su equipo. Si falla, las filas se quedan sin estado y
   los botones de ocultar y suspender lo dicen en vez de adivinar. */
async function sumarEstadoAgentes() {
  try {
    const { data, error } = await sbClient.from('agentes').select('id, activo, hidden, suspended');
    if (error) throw error;
    const estado = new Map((data || []).map((f) => [f.id, f]));
    AGENTES.forEach((a) => { if (estado.has(a.id)) Object.assign(a, estado.get(a.id)); });
  } catch (e) {
    console.warn('No se pudo leer el estado de los agentes:', e.message);
  }
}

/* Slides que el Director armó en el panel. Si no hay ninguno —o no hay base—
   se devuelve null y `buildHero()` cae a los de siempre: la portada nunca se
   queda sin hero por no haber configurado nada. */
let HERO_SLIDES = null;

async function cargarHero() {
  if (!window.sbClient) return null;
  try {
    // Como visitante, igual que los agentes: la portada enseña lo que ve un
    // cliente aunque el Director tenga su sesión abierta.
    const { data, error } = await sbVisitante()
      .from('v_hero_publico')
      .select('*')
      .order('orden', { ascending: true });
    if (error) throw error;
    HERO_SLIDES = (data && data.length) ? data : null;
  } catch (e) {
    console.warn('No se pudo leer el hero configurado:', e.message);
    HERO_SLIDES = null;
  }
  return HERO_SLIDES;
}

/* ===========================================================================
   4. Hero con slides
   =========================================================================== */
/* Un slide armado desde el panel. Los tres fondos son los que ya existían en
   el CSS, para que lo que monte el Director se vea como el resto del sitio. */
/* El retrato del agente en el slide.

   POR QUÉ NO ES UN `background-image` (8-sep-2026)
   Lo era, y salía la coronilla. No fue un `background-position` mal puesto:
   es geometría. La banda del hero mide 1224×491 —relación 2.49:1— y las fotos
   de los agentes son retratos de 600×700 —0.86:1—. Con `cover`, para llenar el
   ancho hay que ampliar tanto que **solo cabe el 34% del alto de la foto**.
   Ningún ajuste de posición arregla eso; dos tercios de la persona se quedan
   fuera sí o sí.

   Encima llevaba un velo blanco al 97% para que el texto se leyera encima, que
   es lo que la dejaba lavada.

   Ahora la foto es una COLUMNA propia al lado del texto: se ve entera, nítida
   y sin velo, porque ya no hay texto encima que necesite contraste.

   Solo aplica al fondo `agente`. El fondo `imagen` —la que sube el Director
   desde Apariencia— sigue de fondo a pantalla completa: esa suele ser un
   banner horizontal ya compuesto, y meterla en una columna sería estropearla. */
function bloqueRetrato(foto, nombre) {
  if (!foto) return '';
  /* SIN `loading="lazy"`. En un carrusel es contraproducente: los slides que
     no están activos se ocultan con opacidad, el navegador no los considera
     visibles y nunca dispara la carga — la foto se quedaba en 0×0 y el hueco
     colapsado. Son cuatro imágenes como mucho, y están en lo primero que se
     ve de la página. */
  return `<figure class="hs-retrato">
      <img src="${esc(foto)}" alt="${esc(nombre || '')}" />
    </figure>`;
}

function slideConfigurado(s, activo) {
  const clase = { marca: 'hs-marca', azul: 'hs-agenda',
                  agente: 'hs-agente', imagen: 'hs-agente' }[s.fondo] || 'hs-marca';
  // Un banner de tipo agente cuyo agente se ocultó o se borró se queda sin
  // foto; se degrada al fondo de marca en vez de salir en negro. Igual con una
  // imagen propia que ya no esté.
  const foto = (s.fondo === 'agente' && s.agente_foto) ? s.agente_foto
             : (s.fondo === 'imagen' && s.imagen_url) ? s.imagen_url : null;
  // El retrato del agente va en columna; la imagen propia sigue de fondo.
  const esRetrato = s.fondo === 'agente' && Boolean(foto);
  const bg = (foto && !esRetrato) ? ` style="background-image:url('${esc(foto)}')"` : '';
  const cls = (foto ? clase : (clase === 'hs-agente' ? 'hs-marca' : clase))
            + (esRetrato ? ' hs-con-retrato' : '');

  // El segundo botón solo lo traen los banners de fábrica (ver
  // `bannersDeFabrica`); los que crea el Director llevan uno.
  const segundo = s.cta2_texto
    ? `<button class="btn btn-outline btn-lg" onclick="${esc(s.cta2_accion || '')}">
         <i class="fas fa-location-crosshairs"></i> ${esc(s.cta2_texto)}
       </button>`
    : '';
  const boton = (s.cta_texto || segundo)
    ? `<div class="hs-acciones">
         ${s.cta_texto ? `<a href="${esc(s.cta_url || 'agentes.html')}" class="btn btn-acento btn-lg">
           <i class="fas fa-calendar-check"></i> ${esc(s.cta_texto)}
         </a>` : ''}
         ${segundo}
       </div>`
    : '';

  return `
    <div class="hero-slide ${cls}${activo ? ' activa' : ''}">
      <div class="hs-bg"${bg}></div>
      <div class="hs-inner">
        <div class="hs-texto">
          ${s.etiqueta ? `<p class="hs-label">${esc(s.etiqueta)}</p>` : ''}
          <h2 class="hs-titulo">${esc(s.titulo)}${
            s.titulo_acento ? `<br><span class="acento">${esc(s.titulo_acento)}</span>` : ''}</h2>
          ${s.texto ? `<p class="hs-desc">${esc(s.texto)}</p>` : ''}
          ${boton}
        </div>
        ${esRetrato ? bloqueRetrato(foto, s.agente_nombre) : ''}
      </div>
    </div>`;
}

/* Los cuatro banners de fábrica, como DATOS y no como HTML.

   Los pinta la portada cuando el Director no ha configurado nada, y son
   también el punto de partida que ofrece la sección Apariencia: en vez de
   empezar con una hoja en blanco, se cargan estos y se editan. Antes vivían
   escritos a mano dentro de `buildHero()` y no había forma de llevarlos al
   editor. */
function bannersDeFabrica() {
  const destacados = AGENTES.filter((a) => a.es_destacado).slice(0, 2);
  const lista = [{
    orden: 0, activo: true, fondo: 'marca',
    // Cobertura, no sede: el hero anuncia hasta dónde se atiende (2-sep-2026).
    etiqueta: [CONFIG.ASEGURADORA, CONFIG.COBERTURA || CONFIG.CIUDAD].filter(Boolean).join(' · '),
    titulo: 'Encuentra al agente', titulo_acento: 'que sí te explica',
    texto: 'Agentes con cédula vigente, cerca de ti. Ve su perfil, lee lo que '
         + 'dicen sus clientes y agenda una asesoría sin costo.',
    cta_texto: 'Ver agentes', cta_url: 'agentes.html',
    agente_id: null, imagen_url: null,
    // Segundo botón, solo en el de bienvenida: es el atajo a la búsqueda por
    // ubicación. No se puede crear desde el editor —un banner del Director
    // lleva un botón— pero si se parte de los de fábrica, se conserva.
    cta2_texto: 'Cerca de mí', cta2_accion: 'buscarCerca()',
  }];

  destacados.forEach((a, n) => {
    const ramos = (a.especialidades || a.ramos || []).slice(0, 2)
      .map((r) => (RAMOS[r] || {}).label).filter(Boolean).join(' · ');
    lista.push({
      orden: n + 1, activo: true, fondo: 'agente',
      etiqueta: a.verificado ? 'Cédula verificada' : 'Agente',
      titulo: a.nombre, titulo_acento: '',
      texto: [a.titulo, ramos].filter(Boolean).join(' — '),
      cta_texto: 'Agendar con ' + String(a.nombre).split(' ')[0],
      cta_url: 'agentes.html',
      agente_id: a.id, imagen_url: null,
    });
  });

  lista.push({
    orden: lista.length, activo: true, fondo: 'azul',
    etiqueta: 'Sin costo y sin compromiso',
    titulo: 'Una asesoría de 45 minutos', titulo_acento: 'te puede ahorrar años',
    texto: 'En oficina, en tu domicilio o por videollamada. Tú eliges dónde, '
         + 'cuándo y con quién.',
    cta_texto: 'Agendar ahora', cta_url: 'agentes.html',
    agente_id: null, imagen_url: null,
  });
  return lista;
}

function buildHero() {
  const wrap = $('#heroSlides');
  const dots = $('#heroDots');
  if (!wrap) return;

  // Si el Director configuró slides, mandan los suyos. Si no, los de siempre.
  if (HERO_SLIDES && HERO_SLIDES.length) {
    wrap.innerHTML = HERO_SLIDES.map((s, i) => slideConfigurado(s, i === 0)).join('');
    pintarPuntosHero(dots, HERO_SLIDES.length);
    iniciarCarrusel();
    return;
  }

  // Los de fábrica salen del MISMO sitio que ofrece el editor, para que lo que
  // se ve en la portada y lo que se carga en Apariencia no puedan divergir.
  const deFabrica = bannersDeFabrica();
  wrap.innerHTML = deFabrica.map((s, i) => slideConfigurado({
    ...s,
    // `slideConfigurado` espera la foto ya resuelta, como la trae la vista.
    agente_foto: s.fondo === 'agente' && s.agente_id
      ? (AGENTES.find((a) => String(a.id) === String(s.agente_id)) || {}).foto : null,
    agente_nombre: s.fondo === 'agente' && s.agente_id
      ? (AGENTES.find((a) => String(a.id) === String(s.agente_id)) || {}).nombre : '',
  }, i === 0)).join('');
  pintarPuntosHero(dots, deFabrica.length);
  iniciarCarrusel();
}

/* Los puntos de abajo. Extraído para que los slides del panel y los de
   respaldo compartan exactamente el mismo comportamiento. */
function pintarPuntosHero(dots, cuantos) {
  if (!dots) return;
  dots.innerHTML = Array.from({ length: cuantos }, (_, i) =>
    `<button class="hero-dot ${i === 0 ? 'activo' : ''}" data-i="${i}" aria-label="Slide ${i + 1}"></button>`
  ).join('');
  dots.onclick = (e) => {
    const b = e.target.closest('[data-i]');
    if (b) irASlide(Number(b.dataset.i));
  };
}

let heroIndex = 0;
let heroTimer = null;

function irASlide(i) {
  const slides = $$('.hero-slide');
  if (!slides.length) return;
  heroIndex = (i + slides.length) % slides.length;
  slides.forEach((s, n) => s.classList.toggle('activa', n === heroIndex));
  $$('.hero-dot').forEach((d, n) => d.classList.toggle('activo', n === heroIndex));
  reiniciarCarrusel();
}

function iniciarCarrusel() {
  reiniciarCarrusel();
  const hero = $('#hero');
  if (!hero) return;

  // Se pausa al pasar el mouse: nada peor que leer y que la slide se vaya.
  hero.addEventListener('mouseenter', pausarCarrusel);
  hero.addEventListener('mouseleave', reiniciarCarrusel);

  // En un celular no hay mouseenter, así que el hero rotaba mientras el
  // visitante leía y el botón se le iba de abajo del dedo. Al tocar se para;
  // se reanuda al levantar el dedo, con margen para completar el toque.
  hero.addEventListener('touchstart', pausarCarrusel, { passive: true });
  hero.addEventListener('touchend', () => setTimeout(reiniciarCarrusel, 4000), { passive: true });

  // Deslizar con el dedo: hacia la izquierda avanza, hacia la derecha regresa.
  // Solo cuenta si el gesto es claramente horizontal; uno en diagonal es
  // alguien bajando por la página y no debe cambiarle el slide. Un toque
  // corto tampoco: se queda en clic al botón.
  let x0 = null, y0 = null;
  hero.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) { x0 = null; return; }
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
  }, { passive: true });
  hero.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    irASlide(heroIndex + (dx < 0 ? 1 : -1));
  }, { passive: true });
  hero.addEventListener('touchcancel', () => { x0 = null; }, { passive: true });

  // Con la pestaña en segundo plano no tiene sentido gastar el intervalo.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pausarCarrusel(); else reiniciarCarrusel();
  });
}

function pausarCarrusel() {
  clearInterval(heroTimer);
  heroTimer = null;
}

function reiniciarCarrusel() {
  pausarCarrusel();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  heroTimer = setInterval(() => irASlide(heroIndex + 1), 7000);
}

/* ===========================================================================
   5. Galería de agentes en la portada
   =========================================================================== */
/* Generador con semilla. Hace falta uno propio porque `Math.random()` daría
   una portada distinta en cada recarga y a cada visitante: la rotación tiene
   que ser la misma para todos durante la hora, y cambiar al pasar a la
   siguiente. Es un mulberry32, lo más corto que da una secuencia decente. */
function azarConSemilla(semilla) {
  let s = semilla >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Los 6 de la galería de la portada.

   Si el Director marcó a alguien en Apariencia, salen los suyos. Si no marcó
   a nadie —que es como está de fábrica— rotan solos: 6 al azar, los mismos
   para todo el mundo durante una hora, distintos a la siguiente. Así los 30
   agentes van pasando por la portada en vez de quedarse siempre los primeros
   seis del orden. */
function agentesDePortada() {
  const elegidos = AGENTES.filter((a) => a.en_portada);
  if (elegidos.length) return elegidos.slice(0, 6);

  // La semilla es la hora desde 1970: cambia sola cada 60 minutos y no hace
  // falta guardar nada ni programar ninguna tarea.
  const hora = Math.floor(Date.now() / 3600000);
  const rnd = azarConSemilla(hora);
  const baraja = AGENTES.slice();
  for (let i = baraja.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [baraja[i], baraja[j]] = [baraja[j], baraja[i]];
  }
  return baraja.slice(0, 6);
}

function buildGaleriaAgentes() {
  const el = $('#agenteGallery');
  if (!el) return;

  const lista = agentesDePortada();
  const cuenta = $('#statsCount');
  if (cuenta) cuenta.textContent = AGENTES.length;
  if (!lista.length) return;

  el.innerHTML = lista.map((a) => {
    const ramos = (a.ramos || []).slice(0, 3)
      .map((r) => `<span class="ag-ramo">${esc((RAMOS[r] || {}).label || r)}</span>`).join('');
    const dist = UBICACION_CLIENTE
      ? distanciaKm(UBICACION_CLIENTE.lat, UBICACION_CLIENTE.lng, a.lat, a.lng) : null;
    return `
      <a class="gal-item" href="perfil.html?a=${esc(a.slug)}">
        <img class="gal-img gal-active" src="${esc(a.foto)}" alt="${esc(a.nombre)}" loading="lazy" />
        ${estadoAgenda(a)}
        <div class="gal-info">
          <div class="gal-name">${esc(a.nombre)}
            ${a.verificado ? '<i class="fas fa-circle-check ag-ver" title="Cédula verificada"></i>' : ''}
          </div>
          <div class="ag-meta">
            ${esc(a.zona || a.ciudad || '')}
            ${dist !== null ? ` · a ${dist.toFixed(1)} km` : ''}
            · ${estrellas(a.calificacion)}
          </div>
          <div class="ag-ramos">${ramos}</div>
          <span class="gal-ver">Ver perfil <i class="fas fa-arrow-right" style="font-size:.6rem"></i></span>
        </div>
      </a>`;
  }).join('');
}

/* ===========================================================================
   6. Buscador y geolocalización
   =========================================================================== */
function buildFiltrosBusqueda() {
  const selRamo = $('#searchRamo');
  if (selRamo) {
    selRamo.innerHTML = '<option value="">Todos los ramos</option>' +
      Object.entries(RAMOS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  }
  const selZona = $('#searchZona');
  if (selZona) {
    selZona.innerHTML = CONFIG.ZONAS
      .map((z, i) => `<option value="${i === 0 ? '' : esc(z)}">${esc(z)}</option>`).join('');
  }
  const chips = $('#zonaChips');
  if (chips) {
    chips.innerHTML = CONFIG.ZONAS.map((z, i) =>
      `<a class="city-chip ${i === 0 ? 'activo' : ''}" href="agentes.html${i === 0 ? '' : '?zona=' + encodeURIComponent(z)}">${esc(z)}</a>`
    ).join('');
  }
}

/* Pide ubicación solo cuando el visitante la pide. Si la niega, no se insiste
   ni se bloquea nada: el filtro por zona sigue ahí. */
function buscarCerca() {
  if (!navigator.geolocation) {
    showToast('Tu navegador no permite ubicación. Filtra por zona.', 'error');
    location.href = 'agentes.html';
    return;
  }
  showToast('Buscando agentes cerca de ti…');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      UBICACION_CLIENTE = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      // Viaja en la URL solo para esta navegación; no se guarda en la base.
      location.href = `agentes.html?orden=cerca&lat=${UBICACION_CLIENTE.lat.toFixed(5)}` +
                      `&lng=${UBICACION_CLIENTE.lng.toFixed(5)}`;
    },
    () => {
      showToast('Sin ubicación no hay problema: elige tu zona.', 'error');
      location.href = 'agentes.html';
    },
    { timeout: 8000, maximumAge: 300000 }
  );
}

/* ---------------------------------------------------------------------------
   Código postal — la vía sin permisos

   El GPS es el mejor dato pero pide un permiso, y un permiso es una pantalla
   donde el visitante se puede ir. El código postal lo escribe cualquiera en
   tres segundos, no pide nada al navegador y es lo bastante fino para ordenar
   por cercanía en una ciudad. Convive con el GPS, no lo sustituye: quien
   quiera precisión de calle sigue teniendo «Cerca de mí».

   LOS RANGOS SON REALES, no inventados. Verificados el 1-sep-2026 contra
   micodigopostal.org (catálogo de SEPOMEX):
     Guadalajara          44100–44990
     Zapopan              45010–45245
     San Pedro Tlaquepaque 45500–45638
     Tlajomulco de Zúñiga  45640–45679
   Y los CP concretos de las colonias donde están las oficinas:
     Guadalajara Centro 44100 · Obrera Centro 44140 · Lafayette 44150 ·
     Americana 44160 · Chapultepec Country 44620 · Providencia 44630 ·
     Puerta de Hierro / Andares 45116

   ⚠️ LIMITACIÓN, y conviene tenerla presente: los rangos de MUNICIPIO están
   verificados uno por uno; los dos tramos finos de dentro de Guadalajara
   —Chapultepec y Providencia— están EXTRAPOLADOS de los CP de arriba, porque
   cargar el catálogo completo de SEPOMEX son miles de filas. En el peor caso
   el visitante aparece en la zona vecina, a un par de kilómetros, y el orden
   por cercanía se resiente un poco; nunca acaba en otra ciudad. Si algún día
   se carga el catálogo oficial, esta tabla se borra entera.

   El orden de la lista MANDA: gana el primer rango que case, así que los
   tramos finos van antes que el del municipio que los contiene.
   --------------------------------------------------------------------------- */
/* Los rangos de CP de Jalisco. Cada entrada apunta a un LUGAR del mapa, y hay
   dos clases de lugar:

     · `zona`  — una de las nuestras, donde SÍ hay agentes. El punto no se
                 escribe aquí: lo calcula `centroDeZona()` promediando a sus
                 agentes, así nunca se desincroniza.
     · `lat/lng` — una cabecera municipal donde todavía NO hay agentes. El
                 punto es fijo porque no hay nadie de quien deducirlo.

   Los rangos con nombre de municipio están VERIFICADOS uno por uno contra
   micodigopostal.org (catálogo de SEPOMEX), el 1 y 2-sep-2026. Los cuatro
   últimos son redes de seguridad por prefijo: Jalisco entero va de 44000 a
   49999, y un CP que no caiga en ningún municipio conocido cae en la región
   que le toca por su primer par de dígitos. Peor sería no reconocerlo.

   ⚠️ DOS NIVELES DE PRECISIÓN, y conviene no confundirlos:
     · Municipio  — verificado. El visitante acaba en su municipio real.
     · Región     — aproximado. El visitante acaba en la cabecera de su región,
                    que puede estar a decenas de km. Da igual para ordenar
                    agentes que están todos en la ZMG, y se nota si algún día
                    hay agentes repartidos por el estado. Entonces tocará
                    cargar el catálogo de SEPOMEX completo y borrar esta tabla.

   El orden MANDA: gana el primer rango que case, así que lo fino va antes que
   lo grueso y las redes de seguridad van al final. */
const CP_LUGARES = [
  // ── Zona Metropolitana de Guadalajara — aquí están los 30 agentes ────────
  { desde: 44140, hasta: 44189, zona: 'Chapultepec' },   // Obrera, Lafayette, Americana
  { desde: 44600, hasta: 44699, zona: 'Providencia' },   // Providencia, Chapultepec Country
  { desde: 44100, hasta: 44990, zona: 'Centro' },        // resto de Guadalajara
  { desde: 45110, hasta: 45129, zona: 'Andares' },       // Puerta de Hierro
  { desde: 45010, hasta: 45245, zona: 'Zapopan' },       // resto de Zapopan
  { desde: 45500, hasta: 45638, zona: 'Tlaquepaque' },
  { desde: 45640, hasta: 45679, zona: 'Tlajomulco' },

  // ── Resto de Jalisco — sin agentes propios todavía ──────────────────────
  { desde: 45400, hasta: 45429, lugar: 'Tonalá',              lat: 20.6242, lng: -103.2339 },
  { desde: 45430, hasta: 45465, lugar: 'Zapotlanejo',         lat: 20.6222, lng: -103.0700 },
  { desde: 45680, hasta: 45696, lugar: 'El Salto',            lat: 20.5167, lng: -103.1833 },
  { desde: 45900, hasta: 45946, lugar: 'Chapala',             lat: 20.2953, lng: -103.1917 },
  { desde: 46200, hasta: 46239, lugar: 'Colotlán',            lat: 22.1097, lng: -103.2681 },
  { desde: 46600, hasta: 46729, lugar: 'Ameca',               lat: 20.5486, lng: -104.0431 },
  { desde: 47400, hasta: 47539, lugar: 'Lagos de Moreno',     lat: 21.3557, lng: -101.9358 },
  { desde: 47600, hasta: 47729, lugar: 'Tepatitlán',          lat: 20.8169, lng: -102.7639 },
  { desde: 47780, hasta: 47899, lugar: 'Ocotlán',             lat: 20.3500, lng: -102.7667 },
  { desde: 48260, hasta: 48399, lugar: 'Puerto Vallarta',     lat: 20.6534, lng: -105.2253 },
  { desde: 48900, hasta: 48926, lugar: 'Autlán de Navarro',   lat: 19.7700, lng: -104.3667 },
  { desde: 49000, hasta: 49113, lugar: 'Ciudad Guzmán',       lat: 19.7000, lng: -103.4667 },

  // ── Redes de seguridad por región. Aproximadas, y por eso van al final ──
  { desde: 46000, hasta: 46999, lugar: 'la región Valles',    lat: 20.5486, lng: -104.0431, aprox: true },
  { desde: 47000, hasta: 47999, lugar: 'Los Altos',           lat: 20.8169, lng: -102.7639, aprox: true },
  { desde: 48000, hasta: 48999, lugar: 'la costa de Jalisco', lat: 20.6534, lng: -105.2253, aprox: true },
  { desde: 49000, hasta: 49999, lugar: 'el sur de Jalisco',   lat: 19.7000, lng: -103.4667, aprox: true },
  { desde: 45000, hasta: 45999, lugar: 'la zona metropolitana', zona: 'Zapopan',            aprox: true },
];

function esCP(v) { return /^\d{5}$/.test(String(v || '').trim()); }

function lugarDeCP(cp) {
  const n = Number(String(cp).trim());
  if (!Number.isFinite(n)) return null;
  return CP_LUGARES.find((x) => n >= x.desde && n <= x.hasta) || null;
}

/* Nombre legible del sitio al que corresponde un CP, para el chip y los avisos. */
function nombreDeCP(cp) {
  const l = lugarDeCP(cp);
  return l ? (l.zona || l.lugar) : null;
}

/* El centro de una zona propia se CALCULA promediando a sus agentes, en vez de
   guardar otra tabla de coordenadas. Así nunca se desincroniza: si mañana
   entra un agente nuevo en Providencia, el centro se recoloca solo. */
function centroDeZona(zona) {
  const dentro = AGENTES.filter((a) => a.zona === zona && a.lat != null && a.lng != null);
  if (!dentro.length) return null;
  return {
    lat: dentro.reduce((s, a) => s + Number(a.lat), 0) / dentro.length,
    lng: dentro.reduce((s, a) => s + Number(a.lng), 0) / dentro.length,
  };
}

/* Traduce un CP a algo accionable:
     nombre  — cómo se llama ese sitio, para decírselo al visitante
     centro  — desde dónde medir las distancias
     propia  — si ahí HAY agentes nuestros. Cuando es false, el sitio no puede
               prometer cercanía y lo que ofrece es atención por videollamada.
   Devuelve null si el CP no es de Jalisco: mejor decirlo que ordenar por una
   distancia que no significa nada. */
function ubicarPorCP(cp) {
  const l = lugarDeCP(cp);
  if (!l) return null;
  const centro = l.zona ? centroDeZona(l.zona) : { lat: l.lat, lng: l.lng };
  return {
    nombre: l.zona || l.lugar,
    centro,
    propia: Boolean(l.zona),
    aprox: Boolean(l.aprox),
  };
}

function onBuscar(ev) {
  ev.preventDefault();
  const p = new URLSearchParams();
  const q = $('#searchInput') ? $('#searchInput').value.trim() : '';
  const ramo = $('#searchRamo') ? $('#searchRamo').value : '';
  const zona = $('#searchZona') ? $('#searchZona').value : '';
  // Cinco dígitos en el buscador son un código postal, no un nombre. Se
  // reutiliza el campo que ya existe en vez de añadir otro: un formulario con
  // un hueco más es un formulario que la gente abandona antes.
  if (esCP(q)) {
    const u = ubicarPorCP(q);
    if (u) {
      p.set('cp', q);
      if (u.centro) {
        p.set('orden', 'cerca');
        p.set('lat', u.centro.lat.toFixed(5));
        p.set('lng', u.centro.lng.toFixed(5));
      } else {
        // Zona sin agentes: no hay distancia que calcular, pero sí zona.
        p.set('zona', u.zona);
      }
      if (ramo) p.set('ramo', ramo);
      location.href = 'agentes.html?' + p;
      return;
    }
    showToast('No reconocemos ese código postal en Guadalajara. Elige tu zona.', 'error');
    return;
  }

  if (q) p.set('q', q);
  if (ramo) p.set('ramo', ramo);
  if (zona) p.set('zona', zona);
  location.href = 'agentes.html' + (p.toString() ? '?' + p : '');
}

/* ===========================================================================
   7. Navegación móvil
   =========================================================================== */
function initNav() {
  const btn = $('#navMenuBtn');
  const drawer = $('#mobileDrawer');
  const overlay = $('#mobileDrawerOverlay');
  const cerrar = $('#mobileDrawerClose');
  if (!btn || !drawer) return;

  const abrir = (si) => {
    // El CSS portado usa `.open` para el estado abierto del drawer.
    drawer.classList.toggle('open', si);
    if (overlay) overlay.classList.toggle('open', si);
    btn.setAttribute('aria-expanded', String(si));
    drawer.setAttribute('aria-hidden', String(!si));
    document.body.style.overflow = si ? 'hidden' : '';
  };

  btn.addEventListener('click', () => abrir(!drawer.classList.contains('open')));
  if (cerrar)  cerrar.addEventListener('click', () => abrir(false));
  if (overlay) overlay.addEventListener('click', () => abrir(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') abrir(false); });

  const toggle = $('#searchToggle');
  if (toggle) {
    toggle.addEventListener('click', () => {
      const wrap = $('.search-bar-wrap');
      const abierto = wrap.classList.toggle('abierto');
      toggle.setAttribute('aria-expanded', String(abierto));
      if (abierto && $('#searchInput')) $('#searchInput').focus();
    });
  }
}

/* ===========================================================================
   8. Sesión — Supabase Auth
   =========================================================================== */
const RUTA_INICIO = { director: 'panel-director.html', agente: 'panel-agente.html' };

/* Antes cualquier fallo decía «Correo o contraseña incorrectos», incluido el
   límite de intentos, el correo sin confirmar y una caída de red. Eso deja al
   usuario probando la misma contraseña una y otra vez sin saber que el problema
   es otro. Ahora se distingue, y lo que no se reconoce se muestra tal cual en
   vez de esconderse detrás de un mensaje genérico. */
function motivoDeLoginFallido(error) {
  const codigo = (error.code || '').toLowerCase();
  const texto = (error.message || '').toLowerCase();
  const es = (x) => codigo.includes(x) || texto.includes(x);

  if (es('invalid_credentials') || es('invalid login credentials')) {
    return 'Correo o contraseña incorrectos.';
  }
  if (es('email_not_confirmed') || es('email not confirmed')) {
    return 'Esa cuenta existe pero su correo no está confirmado. Tu director tiene que confirmarla.';
  }
  if (es('rate limit') || es('over_request_rate')) {
    return 'Demasiados intentos seguidos. Espera un minuto y vuelve a probar.';
  }
  if (es('user_banned')) return 'Esa cuenta está bloqueada. Contacta a tu director.';
  if (es('failed to fetch') || es('network')) {
    return 'No hay conexión con el servidor. Revisa tu internet.';
  }
  // Nada reconocido: se muestra el mensaje original, que es más útil que
  // inventar una causa.
  return `No se pudo entrar: ${error.message || 'error desconocido'}`;
}

async function doLogin() {
  const err   = $('#loginError');
  const email = $('#loginEmail').value.trim();
  const pass  = $('#loginPass').value;

  const fallar = (msg) => {
    if (err) { err.style.display = 'block'; err.querySelector('span').textContent = msg; }
  };
  if (err) err.style.display = 'none';

  if (!window.sbClient) {
    fallar('El sistema todavía no está conectado a su base de datos. Avisa a quien lo administra.');
    return;
  }
  if (!email || !pass) { fallar('Escribe tu correo y tu contraseña.'); return; }

  const { error } = await sbClient.auth.signInWithPassword({ email, password: pass });
  if (error) { fallar(motivoDeLoginFallido(error)); return; }

  const { data: sesion } = await sbClient.auth.getUser();
  const { data: usuario } = await sbClient
    .from('usuarios').select('rol, activo')
    .eq('auth_user_id', sesion.user.id).maybeSingle();

  if (!usuario)        { await sbClient.auth.signOut(); fallar('Tu cuenta no está dada de alta en ningún equipo.'); return; }
  if (!usuario.activo) { await sbClient.auth.signOut(); fallar('Tu cuenta está desactivada. Contacta a tu director.'); return; }

  location.href = RUTA_INICIO[usuario.rol] || 'index.html';
}

/* ===========================================================================
   9. Arranque
   =========================================================================== */
document.addEventListener('DOMContentLoaded', async () => {
  initNav();
  buildFiltrosBusqueda();

  // Antes de tocar la red: el service worker sirve la caché si no hay señal.
  initPWA();
  initInstalarPWA();
  initCompartir();

  const form = $('#searchForm');
  if (form) form.addEventListener('submit', onBuscar);

  await cargarAgentes();
  // Solo en la portada: es la única pantalla con hero.
  if ($('#heroSlides')) await cargarHero();

  // Cada init se protege buscando su propio elemento: el mismo app.js sirve
  // para todas las páginas, igual que en el proyecto de referencia.
  buildHero();
  buildGaleriaAgentes();
  initDirectorio();
  initRamos();
  initPostular();
  await initPerfil();
  inyectarAvisoDemo();
  inyectarDemoLogin();
  initEnlaceOlvide();
  initAbrirAccesoPorHash();
  await initRecuperar();
  await initPanelDirector();
  await initPanelAgente();
  await reflejarSesionEnPublico();

  // Marca en el navbar y el footer desde config: se cambia en un solo lugar.
  $$('[data-marca]').forEach((el) => { el.textContent = CONFIG.MARCA; });
  $$('[data-tagline]').forEach((el) => { el.textContent = CONFIG.TAGLINE; });
  // Cobertura ≠ sede: la agencia está en una ciudad y atiende un estado.
  $$('[data-cobertura]').forEach((el) => { el.textContent = CONFIG.COBERTURA || CONFIG.CIUDAD; });
  $$('[data-wa-central]').forEach((el) => {
    el.href = waLink(CONFIG.WHATSAPP_CENTRAL, 'Hola, quiero información sobre seguros.');
  });
});

/* ===========================================================================
   10. Directorio de agentes (agentes.html)
   =========================================================================== */
const FILTROS = { q: '', zona: '', ramo: '', modalidad: '', disponible: '',
                  rating: '', distancia: '', orden: 'destacados' };

/* El CP vive fuera de FILTROS a propósito: no filtra a nadie, solo dice desde
   dónde se mide. Meterlo ahí lo habría convertido en un filtro que descarta
   agentes, que es justo lo contrario de lo que hace. */
let CP_BUSCADO = '';

/* La ubicación del visitante NO se guarda en la base (CLAUDE.md §12), y el CP
   tampoco: vive en esta variable y en la URL de esta navegación. */
function aplicarCP(cp) {
  const u = ubicarPorCP(cp);
  if (!u) {
    showToast('No reconocemos ese código postal en Guadalajara. Prueba con tu zona.', 'error');
    return false;
  }
  CP_BUSCADO = cp;
  if (!u.centro) {
    // Zona nuestra pero vacía de agentes: no hay nada de dónde deducir el
    // punto, así que se filtra por ella y se dice, en vez de fingir distancia.
    FILTROS.zona = u.nombre;
    if ($('#fZona')) $('#fZona').value = u.nombre;
    showToast(`Sin agentes en ${u.nombre} todavía; te mostramos los de alrededor.`);
    pintarDirectorio();
    return true;
  }

  UBICACION_CLIENTE = u.centro;
  FILTROS.orden = 'cerca';
  if ($('#ordenSel')) $('#ordenSel').value = 'cerca';
  if ($('#fDistancia')) $('#fDistancia').classList.remove('oculto');

  /* Fuera de la ZMG no se puede prometer cercanía y decir «ordenado por
     cercanía» sería burlarse de quien está en Puerto Vallarta. Se dice la
     verdad —el equipo está en Guadalajara— y se ofrece lo que sí hay:
     videollamada. El orden por distancia sigue sirviendo, porque pone
     primero a quien le queda menos lejos. */
  if (!u.propia) {
    mostrarAvisoFuera(u.nombre);
  } else {
    quitarAvisoFuera();
    showToast(`Ordenado por cercanía a ${u.nombre}.`);
  }
  pintarDirectorio();
  return true;
}

/* Aviso para quien escribe un CP de fuera de la ZMG. Se construye desde JS y
   no vive en agentes.html porque solo existe en ese caso; meterlo en el HTML
   de las nueve pantallas sería markup muerto el 99% del tiempo.

   Decir «no hay nadie en tu ciudad» y callarse deja al visitante en un
   callejón. Se dice, y se ofrece de inmediato lo único que sí se puede
   cumplir: los que atienden por videollamada. */
function mostrarAvisoFuera(nombre) {
  quitarAvisoFuera();
  const chips = $('#dirChips');
  if (!chips) return;
  const cuantos = AGENTES.filter((a) => (a.modalidades || []).includes('videollamada')).length;
  chips.insertAdjacentHTML('beforebegin', `
    <div class="dir-aviso-fuera" id="dirAvisoFuera">
      <i class="fas fa-circle-info"></i>
      <div>
        <b>Todavía no tenemos agente en ${esc(nombre)}.</b>
        El equipo está en Guadalajara, y ${cuantos} de ellos
        ${cuantos === 1 ? 'atiende' : 'atienden'} por videollamada — misma
        asesoría, misma cédula, sin que te muevas.
        <button type="button" class="btn btn-outline btn-sm" onclick="soloVideollamada()">
          <i class="fas fa-video"></i> Ver quién atiende en línea
        </button>
      </div>
    </div>`);
}

function quitarAvisoFuera() {
  const el = $('#dirAvisoFuera');
  if (el) el.remove();
}

function soloVideollamada() {
  FILTROS.modalidad = 'videollamada';
  if ($('#fModalidad')) $('#fModalidad').value = 'videollamada';
  pintarDirectorio();
}

function quitarCP() {
  CP_BUSCADO = '';
  UBICACION_CLIENTE = null;
  quitarAvisoFuera();
  if (FILTROS.orden === 'cerca') {
    FILTROS.orden = 'destacados';
    if ($('#ordenSel')) $('#ordenSel').value = 'destacados';
  }
  pintarDirectorio();
}

function initDirectorio() {
  const grid = $('#dirGrid');
  if (!grid) return;

  // La portada manda aquí con los filtros ya elegidos.
  const p = new URLSearchParams(location.search);
  FILTROS.q     = p.get('q') || '';
  FILTROS.zona  = p.get('zona') || '';
  FILTROS.ramo  = p.get('ramo') || '';
  FILTROS.orden = p.get('orden') || 'destacados';
  if (p.get('lat') && p.get('lng')) {
    UBICACION_CLIENTE = { lat: Number(p.get('lat')), lng: Number(p.get('lng')) };
  }
  // El CP no filtra: ubica. Se guarda solo para poder decir de dónde salió el
  // orden, y para que el chip se pueda quitar como cualquier otro filtro.
  CP_BUSCADO = esCP(p.get('cp')) ? p.get('cp') : '';
  // Un CP en el buscador es una ubicación, no un texto que buscar entre los
  // nombres: dejarlo en FILTROS.q no encontraría a nadie y saldría vacío.
  if (esCP(FILTROS.q)) FILTROS.q = '';

  $('#fZona').innerHTML = CONFIG.ZONAS
    .map((z, i) => `<option value="${i === 0 ? '' : esc(z)}">${i === 0 ? 'Todas las zonas' : esc(z)}</option>`).join('');
  $('#fRamo').innerHTML = '<option value="">Todos los seguros</option>' +
    Object.entries(RAMOS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('#fModalidad').innerHTML = '<option value="">Cualquier modalidad</option>' +
    Object.entries(MODALIDADES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');

  $('#dirBusqueda').value = CP_BUSCADO || FILTROS.q;
  $('#fZona').value = FILTROS.zona;
  $('#fRamo').value = FILTROS.ramo;
  $('#ordenSel').value = FILTROS.orden;

  const sync = (sel, campo) => {
    const el = $(sel);
    if (el) el.addEventListener('change', () => { FILTROS[campo] = el.value; pintarDirectorio(); });
  };
  sync('#fZona', 'zona'); sync('#fRamo', 'ramo'); sync('#fModalidad', 'modalidad');
  sync('#fDisponible', 'disponible'); sync('#fRating', 'rating');
  sync('#fDistancia', 'distancia'); sync('#ordenSel', 'orden');

  let t;
  $('#dirBusqueda').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => {
      const v = e.target.value.trim();
      if (esCP(v)) { aplicarCP(v); return; }
      if (CP_BUSCADO && !v) quitarCP();
      FILTROS.q = v; pintarDirectorio();
    }, 250);
  });

  $('#btnLimpiar').addEventListener('click', limpiarFiltros);
  $('#btnCerca').addEventListener('click', pedirUbicacion);

  $('#dirChips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-quitar]');
    if (!chip) return;
    // El CP no vive en FILTROS: deshacerlo es devolver el orden y olvidar la
    // ubicación, no vaciar un campo.
    if (chip.dataset.quitar === 'cp') {
      if ($('#dirBusqueda')) $('#dirBusqueda').value = '';
      quitarCP();
      return;
    }
    FILTROS[chip.dataset.quitar] = '';
    const sel = { zona: '#fZona', ramo: '#fRamo', modalidad: '#fModalidad',
                  disponible: '#fDisponible', rating: '#fRating',
                  distancia: '#fDistancia', q: '#dirBusqueda' }[chip.dataset.quitar];
    if (sel && $(sel)) $(sel).value = '';
    pintarDirectorio();
  });

  grid.addEventListener('click', (e) => {
    const ojo = e.target.closest('[data-quick]');
    if (ojo) { e.preventDefault(); abrirVistaRapida(ojo.dataset.quick); }
  });

  if (UBICACION_CLIENTE) $('#fDistancia').classList.remove('oculto');
  // Si se llegó aquí desde la portada con un CP de fuera, el aviso tiene que
  // salir igual que si se hubiera escrito aquí mismo.
  if (CP_BUSCADO) {
    const u = ubicarPorCP(CP_BUSCADO);
    if (u && !u.propia) mostrarAvisoFuera(u.nombre);
  }
  pintarDirectorio();
}

function limpiarFiltros() {
  // «Limpiar» tiene que dejar la pantalla como recién abierta, y eso incluye
  // el orden por cercanía: si no, quedaba un orden por distancia sin ningún
  // chip que explicara de dónde salía.
  CP_BUSCADO = '';
  UBICACION_CLIENTE = null;
  quitarAvisoFuera();
  Object.keys(FILTROS).forEach((k) => { FILTROS[k] = k === 'orden' ? 'destacados' : ''; });
  ['#fZona', '#fRamo', '#fModalidad', '#fDisponible', '#fRating', '#fDistancia', '#dirBusqueda']
    .forEach((s) => { if ($(s)) $(s).value = ''; });
  if ($('#ordenSel')) $('#ordenSel').value = 'destacados';
  pintarDirectorio();
}

function pedirUbicacion() {
  if (!navigator.geolocation) { showToast('Tu navegador no permite ubicación.', 'error'); return; }
  const btn = $('#btnCerca');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Buscando…';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      UBICACION_CLIENTE = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      FILTROS.orden = 'cerca';
      $('#ordenSel').value = 'cerca';
      $('#fDistancia').classList.remove('oculto');
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-location-crosshairs"></i> Cerca de mí';
      showToast('Listo, ordenado por distancia.');
      pintarDirectorio();
    },
    () => {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-location-crosshairs"></i> Cerca de mí';
      // Sin ubicación no se bloquea nada: la zona sigue siendo el filtro real.
      showToast('Sin ubicación: filtra por zona y funciona igual.', 'error');
    },
    { timeout: 8000, maximumAge: 300000 }
  );
}

function agentesFiltrados() {
  let lista = AGENTES.slice();

  if (FILTROS.q) {
    const q = FILTROS.q.toLowerCase();
    lista = lista.filter((a) =>
      (a.nombre || '').toLowerCase().includes(q) ||
      (a.titulo || '').toLowerCase().includes(q) ||
      (a.zona || '').toLowerCase().includes(q) ||
      (a.ramos || []).some((r) => (RAMOS[r] || {}).label.toLowerCase().includes(q)));
  }
  if (FILTROS.zona)       lista = lista.filter((a) => a.zona === FILTROS.zona);
  if (FILTROS.ramo)       lista = lista.filter((a) => (a.ramos || []).includes(FILTROS.ramo));
  if (FILTROS.modalidad)  lista = lista.filter((a) => (a.modalidades || []).includes(FILTROS.modalidad));
  if (FILTROS.disponible) lista = lista.filter((a) => a.disponible);
  if (FILTROS.rating)     lista = lista.filter((a) => Number(a.calificacion) >= Number(FILTROS.rating));

  // La distancia solo existe si el visitante compartió su ubicación.
  if (UBICACION_CLIENTE) {
    lista.forEach((a) => {
      a._km = distanciaKm(UBICACION_CLIENTE.lat, UBICACION_CLIENTE.lng, a.lat, a.lng);
    });
    if (FILTROS.distancia) {
      lista = lista.filter((a) => a._km !== null && a._km <= Number(FILTROS.distancia));
    }
  }

  const orden = {
    cerca:       (a, b) => (a._km ?? 9e9) - (b._km ?? 9e9),
    rating:      (a, b) => b.calificacion - a.calificacion,
    citas:       (a, b) => (b.num_citas || 0) - (a.num_citas || 0),
    nuevos:      (a, b) => (b.es_nuevo ? 1 : 0) - (a.es_nuevo ? 1 : 0),
    experiencia: (a, b) => (b.anios_experiencia || 0) - (a.anios_experiencia || 0),
    destacados:  (a, b) => (b.es_destacado ? 1 : 0) - (a.es_destacado ? 1 : 0) ||
                           b.calificacion - a.calificacion,
  }[FILTROS.orden];

  // Ordenar por cercanía sin ubicación no significa nada: se avisa y se ignora.
  if (FILTROS.orden === 'cerca' && !UBICACION_CLIENTE) {
    return lista.sort(orden ? orden : () => 0);
  }
  return lista.sort(orden);
}

function tarjetaAgente(a) {
  // Dos ramos, no tres: con la tarjeta a 5 por fila, el tercero salta de línea
  // y descuadra la altura de toda la fila.
  const ramos = (a.ramos || []).slice(0, 2)
    .map((r) => `<span class="pill pill-sm">${esc((RAMOS[r] || {}).label || r)}</span>`).join('');

  // La distancia solo aparece si el visitante compartió su ubicación; ocupa el
  // lugar de los años de experiencia, que es el dato menos decisivo de los dos.
  const kmSobreFoto = a._km !== null && a._km !== undefined
    ? `<span class="agente-card-sf-km">a ${a._km.toFixed(1)} km</span>`
    : `<span class="agente-card-sf-exp"><i class="fas fa-id-card"></i> ${a.anios_experiencia || 0} años</span>`;

  return `
    <article class="agente-card">
      <a class="agente-card-img-wrap" href="perfil.html?a=${esc(a.slug)}">
        <img class="agente-card-img" src="${esc(a.foto)}" alt="${esc(a.nombre)}" loading="lazy" />
        ${estadoAgenda(a)}
        <div class="card-top-status">
          <button class="card-quick" data-quick="${esc(a.slug)}" aria-label="Vista rápida de ${esc(a.nombre)}">
            <i class="fas fa-eye"></i>
          </button>
          ${a.es_nuevo ? '<span class="pill pill-acento">Nuevo</span>' : ''}
        </div>
        <div class="agente-card-sobrefoto">
          <div class="agente-card-sf-nombre">
            <span class="agente-card-sf-n">${esc(a.nombre)}${a.verificado
              ? '<i class="fas fa-circle-check ver-badge" title="Cédula verificada"></i>' : ''}</span>
            <span class="agente-card-sf-rate">★ ${Number(a.calificacion).toFixed(1)}
              <small>(${a.num_resenas || 0})</small></span>
          </div>
          <div class="agente-card-sf-meta">
            <span><i class="fas fa-location-dot"></i> ${esc(a.zona || a.ciudad || '')}</span>
            <span class="agente-card-sf-sep">·</span>
            ${kmSobreFoto}
          </div>
        </div>
      </a>
      <div class="agente-card-body">
        <p class="agente-card-desc">${esc(a.titulo || '')}</p>
        <div class="agente-card-tags">${ramos}</div>
        <a class="btn btn-acento btn-sm agente-card-cta" href="perfil.html?a=${esc(a.slug)}">
          <i class="fas fa-calendar-check"></i> Agendar
        </a>
      </div>
    </article>`;
}

function pintarDirectorio() {
  const lista = agentesFiltrados();
  const grid = $('#dirGrid');
  const vacio = $('#dirVacio');

  $('#resultsCount').textContent = lista.length;
  grid.innerHTML = lista.map(tarjetaAgente).join('');
  vacio.classList.toggle('oculto', lista.length > 0);
  grid.classList.toggle('oculto', lista.length === 0);

  // Chips de lo que está filtrando ahora mismo, cada uno removible.
  const etiquetas = {
    q: FILTROS.q && `“${FILTROS.q}”`,
    zona: FILTROS.zona,
    ramo: FILTROS.ramo && (RAMOS[FILTROS.ramo] || {}).label,
    modalidad: FILTROS.modalidad && (MODALIDADES[FILTROS.modalidad] || {}).label,
    disponible: FILTROS.disponible && 'Disponibles ahora',
    rating: FILTROS.rating && `${FILTROS.rating}★ o más`,
    distancia: FILTROS.distancia && `hasta ${FILTROS.distancia} km`,
    // Dice la zona además del número: «45116» no le dice nada a nadie, pero
    // «CP 45116 · Andares» deja ver de inmediato si el visitante se equivocó.
    cp: CP_BUSCADO && `CP ${CP_BUSCADO} · ${nombreDeCP(CP_BUSCADO) || 'tu zona'}`,
  };
  $('#dirChips').innerHTML = Object.entries(etiquetas)
    .filter(([, v]) => v)
    .map(([k, v]) => `<button class="dir-chip" data-quitar="${k}">${esc(v)} <i class="fas fa-times"></i></button>`)
    .join('');
}

function abrirVistaRapida(slug) {
  const a = AGENTES.find((x) => x.slug === slug);
  if (!a) return;
  const ramos = (a.ramos || [])
    .map((r) => `<span class="pill pill-sm">${esc((RAMOS[r] || {}).label || r)}</span>`).join('');
  const modos = (a.modalidades || [])
    .map((m) => `<li><i class="fas ${(MODALIDADES[m] || {}).icono}"></i> ${esc((MODALIDADES[m] || {}).label || m)}</li>`).join('');

  $('#quickBody').innerHTML = `
    <button class="modal-close" onclick="closeModal('quickModal')"><i class="fas fa-times"></i></button>
    <div class="quick-top">
      <img src="${esc(a.foto)}" alt="${esc(a.nombre)}" />
      <div>
        <h3>${esc(a.nombre)} ${a.verificado ? '<i class="fas fa-circle-check ver-badge"></i>' : ''}</h3>
        <p class="quick-titulo">${esc(a.titulo || '')}</p>
        <p class="quick-meta">
          <i class="fas fa-location-dot"></i> ${esc(a.zona || '')} ·
          ${a.anios_experiencia || 0} años · ${estrellas(a.calificacion)}
          ${Number(a.calificacion).toFixed(1)} (${a.num_resenas || 0})
        </p>
      </div>
    </div>
    <p class="quick-desc">${esc(a.descripcion || '')}</p>
    <div class="quick-bloque"><h4>Seguros que maneja</h4><div class="agente-card-tags">${ramos}</div></div>
    <div class="quick-bloque"><h4>Te puede atender</h4><ul class="quick-modos">${modos}</ul></div>
    <div class="quick-acciones">
      <a class="btn btn-acento w-full" href="perfil.html?a=${esc(a.slug)}">
        <i class="fas fa-calendar-check"></i> Ver perfil y agendar
      </a>
    </div>`;
  openModal('quickModal');
}

/* ===========================================================================
   11. Perfil del agente (perfil.html)
   =========================================================================== */

/* Reseñas de respaldo, espejo de db/99_seed_demo.sql. */
const RESENAS_DEMO = {
  'ana-ramirez': [
    { autor: 'Carlos M.', calificacion: 5, texto: 'Ana me explicó punto por punto qué cubría y qué no. Es la primera vez que entiendo mi póliza.', dias: 8 },
    { autor: 'Patricia N.', calificacion: 5, texto: 'Me acompañó todo el trámite del siniestro. Contestaba el teléfono a las 10 de la noche.', dias: 25 },
    { autor: 'Eduardo L.', calificacion: 4, texto: 'Muy clara y honesta. Me dijo que no me convenía el plan que yo quería y me explicó por qué.', dias: 42 },
  ],
  'luis-torres': [
    { autor: 'Héctor V.', calificacion: 5, texto: 'Nos reestructuró la flotilla y bajamos 18% la prima con la misma cobertura.', dias: 8 },
    { autor: 'Adriana C.', calificacion: 4, texto: 'Buen servicio, respondió rápido cada duda.', dias: 25 },
  ],
  'sofia-beltran': [
    { autor: 'Transportes del Bajío', calificacion: 5, texto: 'Manejó nuestras fianzas de cumplimiento sin un solo retraso en tres años.', dias: 10 },
  ],
  'miguel-aguirre': [
    { autor: 'Rodrigo P.', calificacion: 5, texto: 'Joven pero muy preparado. Me hizo números que nadie me había hecho.', dias: 11 },
  ],
  'carolina-vega': [
    { autor: 'Mónica T.', calificacion: 5, texto: 'Me hizo ver que estaba pagando de más por una cobertura que no usaba. Ajustamos y ahorro 400 pesos al mes.', dias: 10 },
    { autor: 'Jorge A.', calificacion: 5, texto: 'Paciente y clarísima. Me explicó tres veces lo del fondo de ahorro hasta que lo entendí.', dias: 27 },
    { autor: 'Silvia R.', calificacion: 4, texto: 'Buen trato. Tardó un poco en mandarme la propuesta pero valió la pena.', dias: 44 },
    { autor: 'Néstor B.', calificacion: 5, texto: 'La recomendé con mi hermano y también quedó contento.', dias: 61 },
  ],
  'ricardo-ibarra': [
    { autor: 'Fabiola M.', calificacion: 5, texto: 'Choqué un sábado en la noche y me contestó al segundo timbrazo. Eso vale más que cualquier descuento.', dias: 11 },
    { autor: 'Ignacio P.', calificacion: 4, texto: 'Cumplido y derecho. Sin letras chiquitas.', dias: 28 },
    { autor: 'Lorena S.', calificacion: 5, texto: 'Nos aseguró la casa y el coche en el mismo trámite. Muy práctico.', dias: 45 },
  ],
  'mariana-cordero': [
    { autor: 'Verónica H.', calificacion: 5, texto: 'Tengo diabetes y tres agentes me habían dicho que no era asegurable. Ella encontró la forma.', dias: 12 },
    { autor: 'Raúl E.', calificacion: 5, texto: 'Sabe muchísimo. Le pregunté por deducibles y coaseguros y me explicó con ejemplos de mi propio caso.', dias: 29 },
    { autor: 'Ana Lucía G.', calificacion: 5, texto: 'Excelente. Me acompañó a la cita del hospital para revisar la cobertura.', dias: 46 },
    { autor: 'Marco A.', calificacion: 4, texto: 'Muy buena asesora, aunque cuesta agendar con ella porque siempre está llena.', dias: 63 },
  ],
  'diego-salcedo': [
    { autor: 'Kevin R.', calificacion: 5, texto: 'Soy repartidor y nadie me quería asegurar la moto. Diego sí.', dias: 10 },
    { autor: 'Tania V.', calificacion: 4, texto: 'Buena atención y precio justo.', dias: 27 },
  ],
  'valeria-ocampo': [
    { autor: 'Diana C.', calificacion: 5, texto: 'Nos atendió por videollamada a las 9 de la noche con el bebé dormido. Muy humana.', dias: 11 },
    { autor: 'Alejandro M.', calificacion: 5, texto: 'Comparó cuatro planes educativos en una tabla y nos dejó decidir. Cero presión.', dias: 28 },
    { autor: 'Brenda L.', calificacion: 5, texto: 'Clarísima con los números. Sabe explicar sin marear.', dias: 45 },
  ],
  'emilio-cardenas': [
    { autor: 'Constructora Arjona', calificacion: 5, texto: 'Nos sacó la fianza de cumplimiento en cuatro días cuando la licitación cerraba en cinco.', dias: 12 },
    { autor: 'Despacho Vera y Asoc.', calificacion: 5, texto: 'Serio y bien preparado. Entiende de contratos, no solo de pólizas.', dias: 29 },
    { autor: 'Ismael T.', calificacion: 4, texto: 'Muy profesional. El trámite tardó pero él estuvo encima todo el tiempo.', dias: 46 },
  ],
  'paulina-renteria': [
    { autor: 'Rosario D.', calificacion: 5, texto: 'Revisó la póliza que tenía desde hace ocho años y estaba asegurada por la mitad del valor de mi casa.', dias: 13 },
    { autor: 'Gerardo N.', calificacion: 4, texto: 'Atenta y puntual.', dias: 30 },
  ],
  'arturo-lozano': [
    { autor: 'Grupo Industrial Poniente', calificacion: 5, texto: 'Lleva nuestra cuenta desde 2011. Nunca hemos tenido un siniestro mal atendido.', dias: 10 },
    { autor: 'Rebeca F.', calificacion: 5, texto: 'Es de la vieja escuela: te visita, te explica en papel y te llama para recordarte la renovación.', dias: 27 },
    { autor: 'Martín O.', calificacion: 5, texto: 'El mejor asesor con el que he trabajado. Sabe de seguros y sabe de negocios.', dias: 44 },
    { autor: 'Elena Q.', calificacion: 4, texto: 'Muy bueno, aunque no es el más rápido con el WhatsApp. Prefiere el teléfono.', dias: 61 },
    { autor: 'Hugo S.', calificacion: 5, texto: 'Me salvó de una cláusula que me dejaba sin cobertura en el almacén.', dias: 78 },
  ],
  'sebastian-munoz': [
    { autor: 'Cristina B.', calificacion: 5, texto: 'Era mi primer seguro de coche y no entendía nada. Me explicó con muchísima paciencia.', dias: 12 },
  ],
  'regina-fuentes': [
    { autor: 'Karla J.', calificacion: 5, texto: 'Nos hizo la comparación contra un fondo de inversión sin adornar nada a su favor. Eso me dio confianza.', dias: 11 },
    { autor: 'Omar P.', calificacion: 4, texto: 'Buena asesoría, muy honesta.', dias: 28 },
    { autor: 'Susana M.', calificacion: 5, texto: 'Le agendé por el sitio y me confirmó en menos de una hora.', dias: 45 },
  ],
  'oscar-villalobos': [
    { autor: 'Fletes del Occidente', calificacion: 5, texto: 'Aseguró 22 unidades y la carga. Nos ahorró un dineral contra lo que traíamos.', dias: 13 },
    { autor: 'Benjamín A.', calificacion: 4, texto: 'Sabe mucho de transporte. A veces tarda en contestar pero resuelve.', dias: 30 },
  ],
  'adriana-solis': [
    { autor: 'Guillermo R.', calificacion: 5, texto: 'Mi esposa estuvo internada tres semanas. Adriana estuvo en el hospital más veces que algunos familiares.', dias: 10 },
    { autor: 'Norma I.', calificacion: 5, texto: 'Sabe exactamente a quién llamar en la aseguradora. Nos autorizaron en horas lo que llevaba días atorado.', dias: 27 },
    { autor: 'Pablo C.', calificacion: 5, texto: 'Impecable. Es la asesora que le recomiendo a mi familia.', dias: 44 },
    { autor: 'Lourdes V.', calificacion: 5, texto: 'Muchos años de experiencia y se nota en cada respuesta.', dias: 61 },
    { autor: 'Andrés G.', calificacion: 4, texto: 'Excelente en lo suyo. Su agenda está muy saturada, hay que planear.', dias: 78 },
  ],
  'fernanda-cazares': [
    { autor: 'Panadería La Espiga', calificacion: 5, texto: 'Nos armó una cobertura del local y del equipo por menos de lo que pensábamos.', dias: 13 },
    { autor: 'Dr. Everardo N.', calificacion: 5, texto: 'Aseguró el consultorio y me incluyó responsabilidad civil profesional. No sabía que existía.', dias: 30 },
    { autor: 'Miriam Z.', calificacion: 4, texto: 'Muy atenta con las PyMEs, que normalmente no le interesan a nadie.', dias: 47 },
  ],
  'ximena-robles': [
    { autor: 'Teresa L.', calificacion: 5, texto: 'Se inundó la planta baja y estábamos cubiertos gracias a que ella insistió en ese endoso.', dias: 10 },
    { autor: 'Roberto M.', calificacion: 4, texto: 'Atenta y muy clara.', dias: 27 },
  ],
  'alonso-guerra': [
    { autor: 'Daniel F.', calificacion: 5, texto: 'Me explicó el seguro de vida sin el discurso catastrofista de siempre. Muy fresco.', dias: 10 },
    { autor: 'Ale N.', calificacion: 5, texto: 'Nos vimos en un café, súper relajado, y salí con las cosas claras.', dias: 27 },
  ],
  'rodrigo-palomar': [
    { autor: 'Edificaciones del Valle', calificacion: 5, texto: 'Tres obras públicas seguidas, tres fianzas sin un solo contratiempo.', dias: 12 },
    { autor: 'Ing. Salvador U.', calificacion: 5, texto: 'Domina el tema de fianzas como pocos en Guadalajara.', dias: 29 },
    { autor: 'Grupo Constructor Mendive', calificacion: 4, texto: 'Muy competente. El precio no es el más bajo pero el servicio lo justifica.', dias: 46 },
  ],
  'daniela-ceballos': [
    { autor: 'Paola R.', calificacion: 5, texto: 'Por fin alguien que me habla a mí y no a mi esposo cuando pregunto por el seguro del coche.', dias: 13 },
    { autor: 'Erika T.', calificacion: 5, texto: 'Aseguró mi departamento y me explicó cada cobertura. Excelente.', dias: 30 },
    { autor: 'Julio C.', calificacion: 4, texto: 'Buen servicio y buena disposición.', dias: 47 },
  ],
  'claudia-mercado': [
    { autor: 'Josefina A.', calificacion: 5, texto: 'Encontró un plan para mi mamá de 71 años cuando ya nos habíamos resignado.', dias: 12 },
    { autor: 'Salvador E.', calificacion: 4, texto: 'Buena asesora, muy dedicada.', dias: 29 },
    { autor: 'Cecilia P.', calificacion: 5, texto: 'Comparó cinco opciones en una hoja y me dejó escoger con calma.', dias: 46 },
  ],
  'natalia-esquivel': [
    { autor: 'Familia Cuéllar', calificacion: 5, texto: 'Cuando falleció mi papá, el pago salió en dos semanas. Ella se encargó de todo el papeleo.', dias: 13 },
    { autor: 'Ernesto M.', calificacion: 5, texto: 'Me explicó lo de los beneficiarios preferentes, que yo tenía mal puesto desde hacía años.', dias: 30 },
    { autor: 'Alicia B.', calificacion: 5, texto: 'Muy profesional y muy humana en un tema que no es fácil de hablar.', dias: 47 },
    { autor: 'Sergio D.', calificacion: 4, texto: 'Buena asesoría. Recomendada.', dias: 64 },
  ],
  'renata-aguilar': [
    { autor: 'Mauricio H.', calificacion: 5, texto: 'La proyección que nos hizo nos abrió los ojos. Empezamos a ahorrar ese mismo mes.', dias: 11 },
    { autor: 'Liliana G.', calificacion: 4, texto: 'Muy clara y sin presionar.', dias: 28 },
  ],
  'isabel-navarro': [
    { autor: 'Néstor A.', calificacion: 5, texto: 'Vive cerca y de verdad llega. Me acompañó con el ajustador.', dias: 11 },
    { autor: 'Perla M.', calificacion: 4, texto: 'Buena atención, muy accesible.', dias: 28 },
  ],
  'gabriela-ponce': [
    { autor: 'Ramiro V.', calificacion: 5, texto: 'Mi perro mordió a un vecino y la responsabilidad civil cubrió todo. Ni sabía que la tenía.', dias: 11 },
    { autor: 'Dulce C.', calificacion: 5, texto: 'Aseguró la casa completa y me explicó qué pasa en un temblor.', dias: 28 },
    { autor: 'Arnulfo P.', calificacion: 4, texto: 'Cumplida y clara.', dias: 45 },
  ],
  'andres-mora': [
    { autor: 'Refaccionaria El Tapatío', calificacion: 5, texto: 'Nos maneja seis camionetas desde hace años. Cero problemas.', dias: 8 },
    { autor: 'Leticia R.', calificacion: 5, texto: 'Me enseñó tres cotizaciones distintas sin que se lo pidiera. Muy transparente.', dias: 25 },
    { autor: 'Joaquín S.', calificacion: 4, texto: 'Buen asesor, siempre disponible.', dias: 42 },
  ],
  'tomas-bribiesca': [
    { autor: 'Marisol E.', calificacion: 4, texto: 'Apenas va empezando pero se nota que le echa ganas. Muy atento.', dias: 12 },
  ],
  'lucia-arriaga': [
    { autor: 'Familia Zambrano', calificacion: 5, texto: 'Mi hijo estudia en Canadá y su cobertura funcionó sin un solo problema cuando se enfermó.', dias: 10 },
    { autor: 'Hilda N.', calificacion: 5, texto: 'Domina las pólizas internacionales, que son un mundo aparte.', dias: 27 },
    { autor: 'Gonzalo M.', calificacion: 5, texto: 'Habla inglés perfecto y eso ayudó muchísimo con la aseguradora extranjera.', dias: 44 },
    { autor: 'Verónica S.', calificacion: 4, texto: 'Excelente, aunque es de las más solicitadas y hay que esperar.', dias: 61 },
  ],
  'javier-zepeda': [
    { autor: 'Plásticos de Occidente', calificacion: 5, texto: 'Unificó siete pólizas dispersas en un solo programa. Encontramos dos huecos de cobertura.', dias: 10 },
    { autor: 'Lic. Fabián R.', calificacion: 4, texto: 'Ordenado y muy metódico. Sabe lo que hace.', dias: 27 },
    { autor: 'Alma D.', calificacion: 5, texto: 'Nos hizo un mapa de riesgos de la planta antes de cotizar. Nadie había hecho eso.', dias: 44 },
  ],
};

/* Fotos de oficina genéricas para completar la galería mientras los agentes
   no suban las suyas. En producción salen de la tabla `fotos`. */
const FOTOS_APOYO = [
  'https://images.unsplash.com/photo-1497366216548-37526070297c?w=900&h=600&fit=crop&auto=format&q=75',
  'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?w=900&h=600&fit=crop&auto=format&q=75',
  'https://images.unsplash.com/photo-1521737604893-d14cc237f11d?w=900&h=600&fit=crop&auto=format&q=75',
];

let PERFIL = null;
let GALERIA = [];
let fsIndex = 0;

const hace = (d) => d === 0 ? 'hoy' : d === 1 ? 'ayer'
  : d < 30 ? `hace ${d} días` : d < 60 ? 'hace un mes' : `hace ${Math.round(d / 30)} meses`;

async function initPerfil() {
  const root = $('#perfilRoot');
  if (!root) return;

  const slug = new URLSearchParams(location.search).get('a');
  // Con un `?a=` que ya no está —un agente que se ocultó, se suspendió o se
  // fue— NO se cae al primero de la lista: los agentes comparten su enlace, y
  // el que lo abriera semanas después vería a OTRO agente y agendaría con él
  // creyendo que era el que le recomendaron. Sin `?a=`, sí: el primero.
  PERFIL = slug ? AGENTES.find((a) => a.slug === slug) : AGENTES[0];

  if (!PERFIL) {
    root.innerHTML = `<div class="dir-vacio" style="margin:3rem 1.25rem">
      <i class="fas fa-user-slash"></i><h3>No encontramos ese agente</h3>
      <p>Puede que ya no esté publicado.</p>
      <a class="btn btn-acento btn-sm" href="agentes.html">Ver todos los agentes</a></div>`;
    return;
  }

  // La marca sale de CONFIG y no escrita a mano: «Asegura» era el nombre viejo
  // del proyecto y seguía saliendo en el título de cada perfil.
  document.title = `${PERFIL.nombre} — agente de seguros en ${PERFIL.zona || PERFIL.ciudad} | ${CONFIG.MARCA}`;
  GALERIA = [PERFIL.foto].concat(FOTOS_APOYO);

  // La agenda se pide junto con las reseñas: el calendario del sidebar la
  // necesita para saber qué días ofrecer.
  const [resenas] = await Promise.all([
    cargarResenas(PERFIL),
    cargarAgendaDelPerfil(PERFIL.id),
  ]);
  root.innerHTML = plantillaPerfil(PERFIL, resenas);
  activarPerfil();
}

async function cargarResenas(a) {
  if (!window.sbClient || String(a.id).startsWith('demo-')) {
    return (RESENAS_DEMO[a.slug] || []).map((r) => ({
      ...r, created_at: new Date(Date.now() - r.dias * 86400000).toISOString(),
    }));
  }
  try {
    const { data, error } = await sbClient
      .from('resenas').select('autor, calificacion, texto, created_at')
      .eq('agente_id', a.id).eq('aprobada', true)
      .order('created_at', { ascending: false }).limit(20);
    if (error) throw error;
    return data || [];
  } catch (e) {
    console.warn('Reseñas: usando respaldo demo.', e.message);
    return RESENAS_DEMO[a.slug] || [];
  }
}

function plantillaPerfil(a, resenas) {
  const ramos = (a.ramos || []).map((r) => {
    const info = RAMOS[r] || { label: r, icono: 'fa-shield' };
    const esp = (a.especialidades || []).includes(r);
    return `<li class="ramo-item ${esp ? 'especialidad' : ''}">
      <i class="fas ${info.icono}" style="color:${info.color || 'var(--acento)'}"></i>
      <span>${esc(info.label)}</span>
      ${esp ? '<span class="pill pill-acento pill-sm">Especialidad</span>' : ''}
    </li>`;
  }).join('');

  const modos = (a.modalidades || []).map((m) => {
    const info = MODALIDADES[m] || { label: m, icono: 'fa-circle' };
    return `<li><i class="fas ${info.icono}"></i> ${esc(info.label)}</li>`;
  }).join('');

  const prom = resenas.length
    ? (resenas.reduce((s, r) => s + r.calificacion, 0) / resenas.length) : Number(a.calificacion || 5);

  // Distribución 5→1 estrellas, para las barras
  const dist = [5, 4, 3, 2, 1].map((n) => {
    const c = resenas.filter((r) => r.calificacion === n).length;
    return { n, c, pct: resenas.length ? (c / resenas.length) * 100 : 0 };
  });

  const cercanos = AGENTES.filter((x) => x.slug !== a.slug).slice(0, 3).map((x) => `
    <a class="cercano" href="perfil.html?a=${esc(x.slug)}">
      <img src="${esc(x.foto)}" alt="${esc(x.nombre)}" />
      <div>
        <strong>${esc(x.nombre)}</strong>
        <span>${esc(x.zona || '')} · ${estrellas(x.calificacion)}</span>
      </div>
    </a>`).join('');

  const wa = waLink(a.whatsapp, `Hola ${a.nombre}, te vi en ${CONFIG.MARCA} y quiero preguntarte sobre un seguro.`);

  return `
  <!-- Carrusel -->
  <section class="pf-hero">
    <div class="pf-hero-bg" style="background-image:url('${esc(GALERIA[0])}')"></div>
    <div class="pf-hero-inner">
      <img class="pf-foto" src="${esc(a.foto)}" alt="${esc(a.nombre)}" />
      <div class="pf-encabezado">
        <div class="pf-pills">
          ${estadoAgenda(a, false)}
          ${a.verificado ? '<span class="pill pill-acento"><i class="fas fa-circle-check"></i> Cédula verificada</span>' : ''}
          ${a.top10 ? '<span class="pill pill-acento"><i class="fas fa-award"></i> Top del equipo</span>' : ''}
        </div>
        <h1 class="pf-nombre">${esc(a.nombre)}</h1>
        <p class="pf-titulo">${esc(a.titulo || '')}</p>
        <p class="pf-meta">
          <span><i class="fas fa-location-dot"></i> ${esc(a.zona || '')}, ${esc(a.ciudad || '')}</span>
          <span><i class="fas fa-id-card"></i> ${a.anios_experiencia || 0} años de experiencia</span>
          <span class="pf-rating">${estrellas(prom)} <b>${prom.toFixed(1)}</b>
            <small>(${resenas.length} reseñas)</small></span>
        </p>
        <div class="pf-acciones">
          <button class="btn btn-acento btn-lg" onclick="abrirAgendar()">
            <i class="fas fa-calendar-check"></i> Agendar asesoría
          </button>
          ${wa ? `<a class="btn btn-wa btn-lg" href="${esc(wa)}" target="_blank" rel="noopener">
            <i class="fab fa-whatsapp"></i> WhatsApp</a>` : ''}
          <button type="button" class="btn btn-outline btn-lg btn-compartir"
                  onclick="compartir(this)" aria-expanded="false">
            <i class="fas fa-share-nodes"></i> Compartir
          </button>
        </div>
      </div>
    </div>
  </section>

  <div class="pf-layout">
    <div class="pf-main">

      <section class="pf-bloque">
        <h2>Sobre ${esc(a.nombre.split(' ')[0])}</h2>
        <p class="pf-desc">${esc(a.descripcion || '')}</p>
        <div class="pf-tags">
          ${(a.tags || []).map((t) => `<span class="pill pill-sm">${esc(t)}</span>`).join('')}
        </div>
      </section>

      <section class="pf-bloque">
        <h2>Galería</h2>
        <div class="pf-galeria">
          ${GALERIA.map((u, i) => `
            <button class="pf-thumb" onclick="abrirFullscreen(${i})" aria-label="Ver foto ${i + 1}">
              <img src="${esc(u)}" alt="" loading="lazy" />
            </button>`).join('')}
        </div>
      </section>

      <div class="pf-dos-col">
        <section class="pf-bloque">
          <h2>Seguros que maneja</h2>
          <ul class="ramo-lista">${ramos}</ul>
        </section>
        <section class="pf-bloque">
          <h2>Datos del agente</h2>
          <dl class="pf-datos">
            <div><dt>Cédula CNSF</dt><dd>${esc(a.cedula || 'En trámite')}</dd></div>
            <div><dt>Aseguradora</dt><dd>${esc((a.aseguradoras || ['Aseguradora demo']).join(', '))}</dd></div>
            <div><dt>Experiencia</dt><dd>${a.anios_experiencia || 0} años</dd></div>
            <div><dt>Idiomas</dt><dd>${esc((a.idiomas || []).join(', '))}</dd></div>
            <div><dt>Citas atendidas</dt><dd>${a.num_citas || 0}</dd></div>
          </dl>
          <h3 class="pf-sub">Te puede atender</h3>
          <ul class="pf-modos">${modos}</ul>
        </section>
      </div>

      <section class="pf-bloque" id="resenas">
        <h2>Lo que dicen sus clientes</h2>
        <div class="pf-resumen-resenas">
          <div class="pf-prom">
            <strong>${prom.toFixed(1)}</strong>
            <span>${estrellas(prom)}</span>
            <small>${resenas.length} reseñas</small>
          </div>
          <div class="pf-dist">
            ${dist.map((d) => `
              <div class="pf-dist-fila">
                <span>${d.n}★</span>
                <div class="pf-barra"><div style="width:${d.pct.toFixed(0)}%"></div></div>
                <small>${d.c}</small>
              </div>`).join('')}
          </div>
        </div>
        <ul class="pf-resenas">
          ${resenas.length ? resenas.map((r) => `
            <li>
              <div class="pf-resena-head">
                <strong>${esc(r.autor)}</strong>
                <span class="pf-estrellas">${estrellas(r.calificacion)}</span>
              </div>
              <p>${esc(r.texto || '')}</p>
              <small>${esc(hace(Math.round((Date.now() - new Date(r.created_at)) / 86400000)))}</small>
            </li>`).join('')
            : '<li class="pf-sin-resenas">Todavía no tiene reseñas publicadas. Sé el primero después de tu asesoría.</li>'}
        </ul>
        <p class="pf-nota-resenas">
          <i class="fas fa-shield-halved"></i>
          Solo puede escribir quien tuvo una cita, y cada reseña se revisa antes de publicarse.
        </p>
      </section>
    </div>

    <!-- Sidebar -->
    <aside class="pf-side">
      <div class="pf-card-agendar">
        <h3>Agenda una asesoría</h3>
        <p class="pf-gratis"><i class="fas fa-circle-check"></i> Sin costo y sin compromiso</p>
        <ul class="pf-incluye">
          <li><i class="fas fa-check"></i> Revisión de lo que ya tienes contratado</li>
          <li><i class="fas fa-check"></i> Comparativo de opciones y coberturas</li>
          <li><i class="fas fa-check"></i> Cotización por escrito</li>
        </ul>
        <button class="btn btn-acento w-full btn-lg" onclick="abrirAgendar()">
          <i class="fas fa-calendar-check"></i> Elegir día y hora
        </button>
        ${wa ? `<a class="btn btn-outline w-full" href="${esc(wa)}" target="_blank" rel="noopener">
          <i class="fab fa-whatsapp"></i> Prefiero WhatsApp</a>` : ''}
        <p class="pf-legal">
          La asesoría la da un agente con cédula vigente ante la CNSF.
          Contratar es decisión tuya y siempre después de la cita.
        </p>
      </div>

      <div class="pf-card-cal">
        <h3>Próximos días</h3>
        <div class="pf-dias" id="pfDias"></div>
      </div>

      <div class="pf-card-cercanos">
        <h3>Otros agentes</h3>
        ${cercanos}
      </div>
    </aside>
  </div>`;
}

function activarPerfil() {
  // Los próximos 10 días, marcados con la disponibilidad REAL del agente.
  const cont = $('#pfDias');
  if (cont) {
    const dias = [];
    const d = new Date();
    while (dias.length < 10) {
      d.setDate(d.getDate() + 1);
      if (d.getDay() !== 0) dias.push(new Date(d));   // domingo no
    }
    const configurada = AGENDA_CONFIGURADA();
    cont.innerHTML = dias.map((f) => {
      const iso = fechaISO(f);
      // Si el agente configuró su agenda, manda ella. Si nunca la tocó, se
      // muestran los días hábiles como antes: dejarlo sin citas por no haber
      // entrado al panel sería castigarlo por algo que no sabe que existe.
      const cuantas = configurada ? HORAS_LIBRES(iso).length : 0;
      const libre = configurada ? cuantas > 0 : f.getDay() !== 6;
      return `<button class="pf-dia ${libre ? '' : 'ocupado'}"
                ${libre ? `onclick="abrirAgendar('${iso}')"` : 'disabled'}
                title="${libre
                  ? (cuantas ? `${cuantas} horario${cuantas === 1 ? '' : 's'} libre${cuantas === 1 ? '' : 's'}` : 'Con agenda disponible')
                  : 'Sin horarios ese día'}">
        <span class="pf-dia-sem">${['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'][f.getDay()]}</span>
        <span class="pf-dia-num">${f.getDate()}</span>
        ${libre && cuantas ? `<span class="pf-dia-libres">${cuantas}</span>` : ''}
      </button>`;
    }).join('');
  }

  document.addEventListener('keydown', (e) => {
    if (!$('#fsViewer').classList.contains('activo')) return;
    if (e.key === 'Escape') cerrarFullscreen();
    if (e.key === 'ArrowRight') navFullscreen(1);
    if (e.key === 'ArrowLeft') navFullscreen(-1);
  });
}

/* ── Visor a pantalla completa ── */
function abrirFullscreen(i) {
  fsIndex = i;
  $('#fsImg').src = GALERIA[i];
  $('#fsContador').textContent = `${i + 1} / ${GALERIA.length}`;
  $('#fsViewer').classList.add('activo');
  document.body.style.overflow = 'hidden';
}
function cerrarFullscreen() {
  $('#fsViewer').classList.remove('activo');
  document.body.style.overflow = '';
}
function navFullscreen(d) {
  fsIndex = (fsIndex + d + GALERIA.length) % GALERIA.length;
  $('#fsImg').src = GALERIA[fsIndex];
  $('#fsContador').textContent = `${fsIndex + 1} / ${GALERIA.length}`;
}

/* ── Agendar ── */
function abrirAgendar(fecha) {
  const a = PERFIL;
  const hoy = hoyISO();
  const ramos = (a.ramos || []).map((r) =>
    `<option value="${r}">${esc((RAMOS[r] || {}).label || r)}</option>`).join('');
  const modos = (a.modalidades || []).map((m) =>
    `<option value="${m}">${esc((MODALIDADES[m] || {}).label || m)}</option>`).join('');

  $('#citaBody').innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">Agendar con ${esc(a.nombre.split(' ')[0])}</h3>
      <button class="modal-close" onclick="closeModal('citaModal')"><i class="fas fa-times"></i></button>
    </div>
    <p class="modal-sub">Asesoría sin costo. ${esc(a.nombre.split(' ')[0])} te confirma por WhatsApp.</p>
    <form id="citaForm">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="citaFecha">Día</label>
          <input class="form-input" type="date" id="citaFecha" required
                 min="${hoy}" value="${esc(fecha || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="citaHora">Hora</label>
          <select class="form-input" id="citaHora" required></select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="citaModalidad">¿Dónde?</label>
          <select class="form-input" id="citaModalidad">${modos}</select>
        </div>
        <div class="form-group">
          <label class="form-label" for="citaRamo">¿Qué te interesa?</label>
          <select class="form-input" id="citaRamo">${ramos}</select>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="citaNombre">Tu nombre</label>
        <input class="form-input" type="text" id="citaNombre" required autocomplete="name" />
      </div>
      <div class="form-group">
        <label class="form-label" for="citaWa">Tu WhatsApp</label>
        <input class="form-input" type="tel" id="citaWa" required placeholder="33 1234 5678" autocomplete="tel" />
      </div>
      <div class="form-group">
        <label class="form-label" for="citaMsg">¿Algo que deba saber antes? (opcional)</label>
        <textarea class="form-input" id="citaMsg" rows="2"></textarea>
      </div>
      <div id="citaError" class="login-error"><i class="fas fa-circle-exclamation"></i> <span></span></div>
      <button class="btn btn-acento w-full btn-lg" type="submit" id="citaSubmit">
        <i class="fas fa-paper-plane"></i> Solicitar cita
      </button>
      <p class="pf-legal" style="margin-top:.8rem">
        Tu nombre y tu WhatsApp los ve solo ${esc(a.nombre.split(' ')[0])}. No se publican.
      </p>
    </form>`;

  $('#citaForm').addEventListener('submit', enviarCita);
  pintarHorasLibres();
  $('#citaFecha').addEventListener('change', pintarHorasLibres);
  openModal('citaModal');
}

/* Llena el selector de horas con las franjas que ese día tiene abiertas.

   Antes la hora era un `<input type="time">` libre: el cliente podía pedir las
   3 de la mañana, o una hora que el agente había cerrado, y la cita entraba
   igual. Ahora solo se ofrece lo que está abierto de verdad. */
function pintarHorasLibres() {
  const sel = $('#citaHora');
  const fecha = $('#citaFecha').value;
  if (!sel) return;

  // Sin agenda configurada se ofrece el horario de oficina completo, coherente
  // con que el calendario muestre los días hábiles abiertos.
  const horas = AGENDA_CONFIGURADA() ? HORAS_LIBRES(fecha) : HORAS_AGENDA;

  if (!horas.length) {
    sel.innerHTML = '<option value="">Sin horarios ese día</option>';
    sel.value = '';
    return;
  }
  const previa = sel.value;
  sel.innerHTML = horas.map((h) => `<option value="${h}">${h}</option>`).join('');
  // Se conserva la hora elegida si sigue disponible en la fecha nueva.
  sel.value = horas.includes(previa) ? previa : horas[Math.floor(horas.length / 2)];
}

async function enviarCita(ev) {
  ev.preventDefault();
  const btn = $('#citaSubmit');
  const err = $('#citaError');
  const fallar = (m) => { err.style.display = 'block'; err.querySelector('span').textContent = m; };

  err.style.display = 'none';
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Enviando…';

  const cita = {
    agente_id: PERFIL.id,
    cliente_nombre: $('#citaNombre').value.trim(),
    cliente_whatsapp: $('#citaWa').value.trim(),
    modalidad: $('#citaModalidad').value,
    ramo_interes: $('#citaRamo').value,
    fecha: $('#citaFecha').value,
    hora: $('#citaHora').value,
    mensaje: $('#citaMsg').value.trim() || null,
    estado: 'pendiente',
    origen: 'web',
  };

  /* Si el visitante llegó por el asistente, su caso viaja con la cita para que
     el agente no le haga contar todo otra vez —que es justo la molestia que el
     asistente venía a quitar—. Se manda el RESUMEN, nunca la conversación.
     Ver `db/13_asistente_ia.sql`. */
  const ctx = contextoIAGuardado(PERFIL.slug);
  if (ctx) {
    cita.contexto_ia = ctx.contexto || null;
    cita.ramos_ia    = (ctx.ramos && ctx.ramos.length) ? ctx.ramos : null;
    cita.urgencia_ia = ctx.urgencia || null;
    cita.turnos_ia   = ctx.turnos || null;
  }

  const restaurar = () => {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-paper-plane"></i> Solicitar cita';
  };

  if (!window.sbClient || String(PERFIL.id).startsWith('demo-')) {
    // Sin base conectada la cita no se guarda: hay que decirlo, no fingir.
    setTimeout(() => {
      closeModal('citaModal');
      showToast('Demo: la cita no se guardó porque la base aún no está conectada.');
      restaurar();
    }, 600);
    return;
  }

  try {
    const { error } = await sbClient.from('citas').insert(cita);
    if (error) throw error;
    // Ya cumplió su función: dejarlo vivo pegaría el mismo caso a la siguiente
    // cita que agendara esta persona, aunque fuera de otra cosa.
    limpiarContextoIA();
    closeModal('citaModal');
    showToast(`Listo. ${PERFIL.nombre.split(' ')[0]} te confirma por WhatsApp.`);
  } catch (e) {
    console.error(e);
    fallar('No se pudo enviar. Intenta de nuevo o escríbele por WhatsApp.');
  } finally {
    restaurar();
  }
}

/* ===========================================================================
   12. Sesión de los paneles
   ---------------------------------------------------------------------------
   MODO DEMO: cuando no hay Supabase configurado, los paneles se pueden abrir
   con datos ficticios para poder enseñarlos. Se apaga solo en cuanto pegas la
   URL y la anon key en supabase-config.js — no es un backdoor que sobreviva a
   producción, y no hay ninguna contraseña escrita en este archivo.

   el proyecto de referencia resuelve esto con `admin/admin123` dentro del JS. Eso no se porta.
   =========================================================================== */
const DEMO = !window.sbClient;

const entrarDemo = (rol) => {
  sessionStorage.setItem('demo_rol', rol);
  location.href = rol === 'director' ? 'panel-director.html' : 'panel-agente.html';
};

const sesionDemo = () => (DEMO ? sessionStorage.getItem('demo_rol') : null);

/* Cerrar sesión de verdad.

   Antes era `sbClient.auth.signOut(); location.href = ...` — sin esperar. Y
   `signOut()` devuelve una promesa: navegar de inmediato aborta la petición a
   medio vuelo y la sesión se queda viva en localStorage. El usuario creía haber
   salido y seguía dentro; al volver al inicio, el botón de cuenta le ofrecía
   «Mi panel». En una computadora compartida eso es dejar la cuenta abierta.

   Ahora se espera, y solo entonces se navega. `replace` en vez de `href` para
   que el botón de atrás no regrese al panel. */
async function salirPanel(boton) {
  if (boton) {
    boton.disabled = true;
    boton.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saliendo…';
  }
  sessionStorage.removeItem('demo_rol');

  if (window.sbClient) {
    try {
      const { error } = await sbClient.auth.signOut();
      if (error) throw error;
    } catch (e) {
      // Si el servidor no contesta —sin red, token ya vencido— al menos se
      // borra la sesión de este dispositivo. Salir nunca debe fallar en
      // silencio y dejar al usuario dentro.
      console.warn('signOut remoto falló, se cierra solo aquí:', e.message);
      try { await sbClient.auth.signOut({ scope: 'local' }); } catch (x) { /* ya no hay nada que borrar */ }
    }
  }
  location.replace('index.html');
}

/* Botones de demo dentro del modal de acceso. Solo existen si DEMO está on. */
function inyectarDemoLogin() {
  if (!DEMO) return;
  const modal = $('#loginModal .modal');
  if (!modal || $('#demoAcceso')) return;
  modal.insertAdjacentHTML('beforeend', `
    <div id="demoAcceso" class="demo-acceso">
      <p><i class="fas fa-flask"></i> La base todavía no está conectada.
         Puedes recorrer los paneles con datos de ejemplo:</p>
      <div class="demo-acceso-btns">
        <button class="btn btn-outline btn-sm" onclick="entrarDemo('director')">
          <i class="fas fa-user-tie"></i> Ver panel del Director
        </button>
        <button class="btn btn-outline btn-sm" onclick="entrarDemo('agente')">
          <i class="fas fa-user"></i> Ver panel del Agente
        </button>
      </div>
    </div>`);
}

/**
 * Portero de los paneles. Devuelve { rol, usuario } o redirige y devuelve null.
 * En demo confía en sessionStorage; con Supabase, en la sesión real y en la
 * tabla `usuarios`. La guardia del cliente es comodidad: lo que de verdad
 * protege los datos es el RLS.
 */
async function guardPanel(rolRequerido) {
  const rolDemo = sesionDemo();
  if (rolDemo) {
    if (rolDemo !== rolRequerido) { location.replace(`panel-${rolDemo}.html`); return null; }
    const yo = rolDemo === 'director'
      ? { nombre: 'Luis Lujano', rol: 'director' }
      : Object.assign({ rol: 'agente' }, AGENTES[0]);
    return { rol: rolDemo, usuario: yo, demo: true };
  }

  if (!window.sbClient) { location.replace('index.html'); return null; }

  const { data: s } = await sbClient.auth.getSession();
  if (!s || !s.session) { location.replace('index.html'); return null; }

  const { data: usuario } = await sbClient
    .from('usuarios').select('*').eq('auth_user_id', s.session.user.id).maybeSingle();

  if (!usuario || !usuario.activo) { await sbClient.auth.signOut(); location.replace('index.html'); return null; }
  if (usuario.rol !== rolRequerido) { location.replace(`panel-${usuario.rol}.html`); return null; }

  return { rol: usuario.rol, usuario, demo: false };
}

/* ===========================================================================
   13. Datos de ejemplo de los paneles
   =========================================================================== */
const diasDesde = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return fechaISO(d);   // local, no UTC: ver la nota de `hoyISO()`
};

const CITAS_DEMO = [
  { id:'c1', agente:'ana-ramirez',   cliente:'Carlos Méndez',    wa:'+523311110001', modalidad:'oficina',      ramo:'gastos_medicos', fecha:diasDesde(0),  hora:'11:00', estado:'confirmada', mensaje:'Quiero cotizar gastos médicos para mi familia (4 personas).' },
  { id:'c2', agente:'ana-ramirez',   cliente:'Renata Ochoa',     wa:'+523311110002', modalidad:'videollamada', ramo:'vida',           fecha:diasDesde(1),  hora:'16:30', estado:'pendiente',  mensaje:'Me interesa un seguro de vida, no sé por dónde empezar.' },
  { id:'c3', agente:'ana-ramirez',   cliente:'Grupo Ferretero',  wa:'+523311110003', modalidad:'domicilio',    ramo:'empresarial',    fecha:diasDesde(3),  hora:'10:00', estado:'confirmada', mensaje:'Tenemos 8 camionetas de reparto.' },
  { id:'c4', agente:'luis-torres',   cliente:'Patricia Núñez',   wa:'+523311110007', modalidad:'oficina',      ramo:'auto',           fecha:diasDesde(0),  hora:'13:00', estado:'confirmada', mensaje:'Renovación de mi auto.' },
  { id:'c5', agente:'luis-torres',   cliente:'Héctor Villalobos',wa:'+523311110008', modalidad:'domicilio',    ramo:'empresarial',    fecha:diasDesde(2),  hora:'09:30', estado:'pendiente',  mensaje:'Flotilla de 12 unidades.' },
  { id:'c6', agente:'miguel-aguirre',cliente:'Lucía Guerrero',   wa:'+523311110004', modalidad:'cafe',         ramo:'educativo',      fecha:diasDesde(5),  hora:'18:00', estado:'pendiente',  mensaje:'Plan de ahorro para la universidad de mi hija.' },
  { id:'c7', agente:'sofia-beltran', cliente:'Transportes Bajío',wa:'+523311110010', modalidad:'videollamada', ramo:'fianzas',        fecha:diasDesde(4),  hora:'12:00', estado:'confirmada', mensaje:'Renovación de fianza de cumplimiento.' },
  { id:'c8', agente:'ana-ramirez',   cliente:'Jorge Salinas',    wa:'+523311110005', modalidad:'oficina',      ramo:'auto',           fecha:diasDesde(-12),hora:'12:00', estado:'completada', mensaje:'Renovación de auto.' },
  { id:'c9', agente:'luis-torres',   cliente:'Adriana Cortés',   wa:'+523311110009', modalidad:'oficina',      ramo:'auto',           fecha:diasDesde(-20),hora:'17:00', estado:'completada', mensaje:'' },
  { id:'c10',agente:'miguel-aguirre',cliente:'Rodrigo Palma',    wa:'+523311110011', modalidad:'videollamada', ramo:'vida',           fecha:diasDesde(-8), hora:'19:00', estado:'completada', mensaje:'' },
  { id:'c11',agente:'ana-ramirez',   cliente:'Sin nombre',       wa:'+523311110012', modalidad:'oficina',      ramo:'hogar',          fecha:diasDesde(-3), hora:'11:00', estado:'no_asistio', mensaje:'' },
];

/* Reseñas esperando aprobación del Director. */
const RESENAS_PENDIENTES = [
  { id:'r1', agente:'ana-ramirez',    autor:'Anónimo',     calificacion:5, texto:'Excelente atención, la recomiendo mucho.', dias:2 },
  { id:'r2', agente:'miguel-aguirre', autor:'Anónimo',     calificacion:4, texto:'Buena asesoría sobre el plan educativo. Tardó un poco en contestar.', dias:4 },
  { id:'r3', agente:'luis-torres',    autor:'Fernando R.', calificacion:5, texto:'Me consiguió mejor precio que el que ya tenía. Muy claro con los números.', dias:6 },
];

/* ===========================================================================
   14. Panel del Director (panel-director.html)
   =========================================================================== */

/* Los paneles arrancan con los arreglos de arriba y `cargarDatosDirector()`
   los sustituye por lo que haya en Supabase. Se mantiene el respaldo demo para
   que el panel siga siendo navegable sin base — igual que hace `cargarAgentes()`
   con el directorio público. */
/* Mi fila de `usuarios` con la sesión abierta. Lleva nombre, correo de
   contacto y rol — que no son lo mismo que el correo de acceso, que vive en
   Supabase Auth. */
let MI_USUARIO = null;

let CITAS       = CITAS_DEMO;
let RESENAS_MOD = RESENAS_PENDIENTES;   // pendientes de moderar
let RESENAS_OK  = [];                   // ya publicadas
let POSTULACIONES = [];
let DATOS_REALES_PANEL = false;

async function cargarDatosDirector(sesion) {
  if (!window.sbClient) return;
  // Con sesión demo no se consulta: el RLS le respondería cero filas al
  // anónimo y esos ceros pisarían los arreglos de respaldo, dejando el panel
  // vacío en vez de navegable.
  if (sesion && sesion.demo) return;
  // `agentes` viene de la vista pública, que trae id y slug: con eso se cruzan
  // las citas, que en la base guardan `agente_id`, con el resto del panel, que
  // trabaja por slug.
  const porId = new Map(AGENTES.map((a) => [a.id, a.slug]));
  try {
    const [citas, resenas, postulaciones] = await Promise.all([
      sbClient.from('citas')
        .select('id, agente_id, cliente_nombre, cliente_whatsapp, modalidad, ramo_interes, fecha, hora, estado, mensaje, contexto_ia, urgencia_ia')
        .order('fecha', { ascending: false }),
      // Todas las reseñas de un jalón y se separan en memoria: son pocas y así
      // la pestaña de publicadas también sale de la base en vez de un arreglo.
      sbClient.from('resenas')
        .select('id, agente_id, autor, calificacion, texto, aprobada, rechazada, created_at')
        .order('created_at', { ascending: false }),
      sbClient.from('postulaciones')
        .select('id, nombre, whatsapp, ciudad, cedula, experiencia, ramos, mensaje, estado, created_at')
        .order('created_at', { ascending: false }),
    ]);
    if (citas.error)        throw citas.error;
    if (resenas.error)      throw resenas.error;
    if (postulaciones.error) throw postulaciones.error;

    CITAS = (citas.data || []).map((c) => ({
      id: c.id,
      agente: porId.get(c.agente_id) || '',
      cliente: c.cliente_nombre,
      wa: c.cliente_whatsapp,
      modalidad: c.modalidad,
      ramo: c.ramo_interes,
      contexto: c.contexto_ia || '',
      urgencia: c.urgencia_ia || '',
      fecha: String(c.fecha).slice(0, 10),
      hora: String(c.hora || '').slice(0, 5),
      estado: c.estado,
      // `mensaje` es lo que escribió el cliente al agendar. `notas` es otra
      // columna, privada del agente: leerla aquí mostraba las notas internas
      // como si fueran palabras del cliente.
      mensaje: c.mensaje || '',
    }));
    const todas = (resenas.data || []).map((r) => ({
      id: r.id,
      agente: porId.get(r.agente_id) || '',
      autor: r.autor,
      calificacion: r.calificacion,
      texto: r.texto,
      aprobada: r.aprobada,
      rechazada: r.rechazada,
      dias: Math.max(0, Math.round((Date.now() - new Date(r.created_at)) / 86400000)),
    }));
    RESENAS_MOD  = todas.filter((r) => !r.aprobada && !r.rechazada);
    RESENAS_OK   = todas.filter((r) => r.aprobada);
    POSTULACIONES = (postulaciones.data || []).filter((p) => p.estado !== 'rechazado');
    DATOS_REALES_PANEL = true;
  } catch (e) {
    console.warn('No se pudieron leer citas/reseñas de Supabase, usando demo:', e.message);
  }
}

const agentePorSlug = (slug) => AGENTES.find((a) => a.slug === slug) || {};
const citasDeEquipo = () => CITAS.map((c) => ({ ...c, ag: agentePorSlug(c.agente) }));
const esHoy = (f) => f === hoyISO();

/* ── Gráficas del panel ─────────────────────────────────────────────────────
   A diferencia del proyecto de referencia, donde las cuatro gráficas son
   arreglos escritos a mano, aquí salen de `CITAS` — o sea de Supabase. Si el
   equipo tiene pocas citas, se van a ver pocas: es el dato, no un error.

   Chart.js se carga por CDN en panel-director.html. Si no cargó, cada tarjeta
   dice por qué en vez de dejar un hueco blanco.                              */
const GRAFICAS = [];

function tokenColor(nombre, respaldo) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
  return v || respaldo;
}

function ejesSobrios(color) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { ticks: { color }, grid: { display: false } },
      y: { beginAtZero: true, ticks: { color, precision: 0 }, grid: { color: 'rgba(0,0,0,.06)' } },
    },
  };
}

function buildGraficasDirector() {
  // Al cambiar de sección el HTML se reemplaza entero y los <canvas> viejos
  // desaparecen; sin destruirlas antes, Chart.js conserva las instancias y
  // vuelve a dibujar sobre lienzos que ya no están en el documento.
  while (GRAFICAS.length) { try { GRAFICAS.pop().destroy(); } catch (e) { /* ya no existía */ } }

  const lienzos = ['gCitasMes', 'gEstados', 'gPorAgente', 'gRamos'].map((id) => $('#' + id));
  if (!lienzos[0]) return;

  if (typeof Chart === 'undefined') {
    lienzos.forEach((c) => c && c.parentElement.replaceChildren(
      Object.assign(document.createElement('p'), {
        className: 'admin-vacio',
        textContent: 'No se pudo cargar Chart.js. Revisa la conexión.',
      })));
    return;
  }

  const azul    = tokenColor('--vaxti-azul', '#00224f');
  const naranja = tokenColor('--vaxti-naranja', '#fe6031');
  const tinta   = tokenColor('--t2', '#5a6478');
  const citas   = CITAS;

  const vacio = (canvas, msg) => canvas.parentElement.replaceChildren(
    Object.assign(document.createElement('p'), { className: 'admin-vacio', textContent: msg }));

  /* 1 · Citas por mes — los 6 meses hasta hoy, incluidos los que van en cero.
         Sin rellenar los huecos, tres citas salteadas parecen una tendencia. */
  const meses = [];
  const hoy = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    meses.push({
      clave: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      etiqueta: ['ene', 'feb', 'mar', 'abr', 'may', 'jun',
                 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][d.getMonth()],
    });
  }
  GRAFICAS.push(new Chart(lienzos[0], {
    type: 'line',
    data: {
      labels: meses.map((m) => m.etiqueta),
      datasets: [{
        data: meses.map((m) => citas.filter((c) => c.fecha.slice(0, 7) === m.clave).length),
        borderColor: naranja,
        backgroundColor: 'rgba(254,96,49,.10)',
        fill: true, tension: .35,
        pointBackgroundColor: naranja, pointRadius: 4,
      }],
    },
    options: ejesSobrios(tinta),
  }));

  /* 2 · Estados — dona. Solo los estados que existen; una leyenda con cuatro
         ceros no dice nada. */
  const porEstado = {};
  citas.forEach((c) => { porEstado[c.estado] = (porEstado[c.estado] || 0) + 1; });
  const estados = Object.keys(porEstado);
  if (!estados.length) vacio(lienzos[1], 'Todavía no hay citas.');
  else GRAFICAS.push(new Chart(lienzos[1], {
    type: 'doughnut',
    data: {
      labels: estados.map((e) => (ETIQUETA_ESTADO[e] || { txt: e }).txt),
      datasets: [{
        data: estados.map((e) => porEstado[e]),
        backgroundColor: [naranja, azul, '#4caf82', '#8892a4', '#e05252'],
        borderWidth: 0,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '62%',
      plugins: { legend: { position: 'bottom', labels: { color: tinta, font: { size: 11 }, boxWidth: 12 } } },
    },
  }));

  /* 3 · Citas por agente — barras horizontales: los nombres completos no caben
         en el eje X de un móvil. */
  if (!AGENTES.length) vacio(lienzos[2], 'Todavía no hay agentes.');
  else GRAFICAS.push(new Chart(lienzos[2], {
    type: 'bar',
    data: {
      labels: AGENTES.map((a) => a.nombre),
      datasets: [{
        data: AGENTES.map((a) => citas.filter((c) => c.agente === a.slug).length),
        backgroundColor: azul, borderRadius: 4, barThickness: 18,
      }],
    },
    options: { ...ejesSobrios(tinta), indexAxis: 'y' },
  }));

  /* 4 · Ramos — de `ramo_interes`, o sea lo que el cliente vino a preguntar,
         no lo que el agente dice que vende. */
  const porRamo = {};
  citas.forEach((c) => { if (c.ramo) porRamo[c.ramo] = (porRamo[c.ramo] || 0) + 1; });
  const ramos = Object.keys(porRamo).sort((a, b) => porRamo[b] - porRamo[a]);
  if (!ramos.length) vacio(lienzos[3], 'Ninguna cita trae ramo de interés.');
  else GRAFICAS.push(new Chart(lienzos[3], {
    type: 'bar',
    data: {
      labels: ramos.map((r) => (RAMOS[r] || {}).label || r),
      datasets: [{ data: ramos.map((r) => porRamo[r]), backgroundColor: naranja, borderRadius: 4 }],
    },
    options: ejesSobrios(tinta),
  }));
}

const ETIQUETA_ESTADO = {
  pendiente:  { txt: 'Por confirmar', clase: 'pill-warn' },
  confirmada: { txt: 'Confirmada',    clase: 'pill-ok' },
  completada: { txt: 'Completada',    clase: 'pill-off' },
  cancelada:  { txt: 'Cancelada',     clase: 'pill-off' },
  no_asistio: { txt: 'No asistió',    clase: 'pill-err' },
};

const fechaCorta = (f) => {
  const [y, m, d] = String(f).slice(0, 10).split('-').map(Number);
  return `${d} ${['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'][m - 1]}`;
};

async function initPanelDirector() {
  const main = $('#pdMain');
  if (!main) return;

  const sesion = await guardPanel('director');
  if (!sesion) return;

  MI_USUARIO = sesion.usuario;
  MI_USUARIO_ID = sesion.demo ? null : sesion.usuario.id;

  await Promise.all([cargarDatosDirector(sesion), cargarCorreoAcceso()]);

  $('#pdQuien').innerHTML = `<b>${esc(sesion.usuario.nombre)}</b>${sesion.demo ? ' · demo' : ''}`;

  const pendientes = RESENAS_MOD.length;
  if (pendientes) $('#pdBadgeResenas').textContent = pendientes;
  // Solo las que nadie ha tocado. Antes era un '2' escrito a mano.
  $('#pdBadgePost').textContent = POSTULACIONES.filter((p) => p.estado === 'nueva').length || '';

  const ir = (sec) => {
    $$('.admin-nav-item[data-sec], .panel-bottom-nav-item[data-sec]')
      .forEach((b) => b.classList.toggle('activo', b.dataset.sec === sec));
    main.innerHTML = (SECCIONES_DIRECTOR[sec] || (() => '<p>Sección en construcción.</p>'))();
    main.scrollTop = 0;
    if (sec === 'resenas')       activarModeracion();
    if (sec === 'agentes') repintarAgentes();
    if (sec === 'apariencia') {
      cargarApariencia().then(() => {
        main.innerHTML = seccionApariencia();
        activarApariencia();
      });
    }
    if (sec === 'config')     activarConfig();
    if (sec === 'afiliacion') activarAfiliacion();
    if (sec === 'postulaciones') activarPostulaciones();
    if (sec === 'dashboard') buildGraficasDirector();
    if (sec === 'cartera')   entrarACartera(() => { main.innerHTML = seccionCartera(true); });
    if (sec === 'equipo') {
      if (EQUIPO.cargado) activarEquipo();
      else cargarEquipo().then(() => { main.innerHTML = seccionEquipo(); activarEquipo(); });
    }
  };

  $$('[data-sec]').forEach((b) => {
    if (b.tagName === 'A') return;
    b.addEventListener('click', () => ir(b.dataset.sec));
  });

  // En móvil la barra lateral se oculta y el menú inferior solo lleva cuatro
  // secciones; «Más» abre el resto.
  initMasSecciones(ir);

  if (sesion.demo) {
    // Fuera del grid de .admin-layout: si se inserta dentro, ocupa una celda
    // y empuja el contenido a la fila siguiente, con el ancho del sidebar.
    $('.admin-layout').insertAdjacentHTML('beforebegin', `
      <div class="demo-cinta">
        <i class="fas fa-flask"></i> Modo demo — datos ficticios. Nada de lo que
        toques aquí se guarda. Desaparece sola al conectar la base de datos.
      </div>`);
  }

  ir('dashboard');
}

/* ===========================================================================
   Apariencia — lo que el Director cambia del sitio público sin tocar código.

   Dos cosas: los slides del hero de la portada y el orden en que salen los
   agentes (el mismo orden manda en la galería de la portada y en el
   directorio; se decidió así para que acomode una vez y no dos).

   Todo se guarda en Supabase: `hero_slides` y `agentes.orden_publico`.
   =========================================================================== */
let HERO_EDIT = [];      // los slides tal como se están editando
let ORDEN_EDIT = [];     // los agentes en el orden que se está armando

const FONDOS_HERO = {
  marca:  { label: 'Claro con naranja' },
  azul:   { label: 'Azul de marca' },
  agente: { label: 'Foto de un agente' },
  imagen: { label: 'Mi propia imagen' },
};

/* Límites del bucket `hero`, repetidos aquí para avisar antes de subir. La
   validación de verdad la hace Supabase Storage (db/09_hero_imagen.sql): esta
   solo evita esperar a que suban 8 MB para enterarse de que no caben. */
const IMG_MAX_BYTES = 3 * 1024 * 1024;
const IMG_TIPOS = ['image/jpeg', 'image/png', 'image/webp'];

/* La vista previa: el banner tal como se verá en la portada, con las mismas
   clases del hero real. Se pinta arriba y se actualiza mientras se escribe,
   para que el Director no tenga que imaginarse el resultado ni abrir el sitio
   en otra pestaña para comprobarlo. */
function vistaPreviaBanner(s) {
  const clase = { marca: 'hs-marca', azul: 'hs-agenda',
                  agente: 'hs-agente', imagen: 'hs-agente' }[s.fondo] || 'hs-marca';
  let fondo = '';
  if (s.fondo === 'imagen' && s.imagen_url) fondo = s.imagen_url;
  let nombreAg = '';
  if (s.fondo === 'agente' && s.agente_id) {
    const ag = AGENTES.find((a) => String(a.id) === String(s.agente_id));
    if (ag) { fondo = ag.foto; nombreAg = ag.nombre; }
  }
  const esRetrato = s.fondo === 'agente' && Boolean(fondo);
  const bg = (fondo && !esRetrato) ? ` style="background-image:url('${esc(fondo)}')"` : '';
  const cls = (fondo ? clase : (clase === 'hs-agente' ? 'hs-marca' : clase))
            + (esRetrato ? ' hs-con-retrato' : '');

  return `
    <div class="hero-slide ${cls} activa apar-previa-slide">
      <div class="hs-bg"${bg}></div>
      <div class="hs-inner">
        <div class="hs-texto">
          ${s.etiqueta ? `<p class="hs-label">${esc(s.etiqueta)}</p>` : ''}
          <h2 class="hs-titulo">${esc(s.titulo || 'Título del banner')}${
            s.titulo_acento ? `<br><span class="acento">${esc(s.titulo_acento)}</span>` : ''}</h2>
          ${s.texto ? `<p class="hs-desc">${esc(s.texto)}</p>` : ''}
          ${s.cta_texto ? `<div class="hs-acciones">
              <span class="btn btn-acento btn-lg">
                <i class="fas fa-calendar-check"></i> ${esc(s.cta_texto)}</span>
            </div>` : ''}
        </div>
        ${esRetrato ? bloqueRetrato(fondo, nombreAg) : ''}
      </div>
    </div>`;
}

function filaSlideHero(s, i, total) {
  const esAgente = s.fondo === 'agente';
  const esImagen = s.fondo === 'imagen';
  return `
  <article class="apar-slide${s.abierto ? ' abierto' : ''}" data-i="${i}">
    <header class="apar-slide-head" data-plegar>
      <span class="apar-slide-num">${i + 1}</span>
      <strong>${esc(s.titulo || 'Banner sin título')}</strong>
      <span class="pill pill-sm ${s.activo ? 'pill-ok' : 'pill-off'}">
        ${s.activo ? 'Visible' : 'Apagado'}</span>
      <div class="apar-slide-acciones">
        <button class="icon-btn" data-mover="-1" ${i === 0 ? 'disabled' : ''}
                title="Subir"><i class="fas fa-arrow-up"></i></button>
        <button class="icon-btn" data-mover="1" ${i === total - 1 ? 'disabled' : ''}
                title="Bajar"><i class="fas fa-arrow-down"></i></button>
        <button class="icon-btn" data-toggle title="${s.activo ? 'Apagar' : 'Encender'}">
          <i class="fas fa-eye${s.activo ? '' : '-slash'}"></i></button>
        <button class="icon-btn" data-borrar title="Borrar"><i class="fas fa-trash"></i></button>
      </div>
    </header>

    <div class="apar-campos">
      <label>Texto pequeño de arriba
        <input data-campo="etiqueta" value="${esc(s.etiqueta || '')}"
               placeholder="Guadalajara" maxlength="40" />
      </label>
      <label>Título
        <input data-campo="titulo" value="${esc(s.titulo || '')}"
               placeholder="Encuentra al agente" maxlength="80" />
      </label>
      <label>Segunda línea, en naranja
        <input data-campo="titulo_acento" value="${esc(s.titulo_acento || '')}"
               placeholder="que sí te explica" maxlength="80" />
      </label>
      <label class="apar-ancho">Texto
        <textarea data-campo="texto" rows="2" maxlength="240"
                  placeholder="Una o dos líneas explicando la idea.">${esc(s.texto || '')}</textarea>
      </label>
      <label>Texto del botón
        <input data-campo="cta_texto" value="${esc(s.cta_texto || '')}"
               placeholder="Ver agentes" maxlength="30" />
      </label>
      <label>A dónde lleva
        <select data-campo="cta_url">
          ${['agentes.html', 'ramos.html', 'unete.html', ''].map((u) =>
            `<option value="${u}" ${(s.cta_url || '') === u ? 'selected' : ''}>${
              { 'agentes.html': 'Directorio de agentes', 'ramos.html': 'Tipos de seguro',
                'unete.html': 'Únete al equipo', '': 'Sin botón' }[u]}</option>`).join('')}
        </select>
      </label>
      <label>Fondo
        <select data-campo="fondo">
          ${Object.entries(FONDOS_HERO).map(([k, v]) =>
            `<option value="${k}" ${s.fondo === k ? 'selected' : ''}>${v.label}</option>`).join('')}
        </select>
      </label>
      <label class="${esAgente ? '' : 'oculto'}" data-solo-agente>Qué agente
        <select data-campo="agente_id">
          <option value="">— elige —</option>
          ${AGENTES.map((a) => `<option value="${esc(a.id)}" ${
            String(s.agente_id) === String(a.id) ? 'selected' : ''}>${esc(a.nombre)}</option>`).join('')}
        </select>
      </label>

      <div class="apar-ancho ${esImagen ? '' : 'oculto'}" data-solo-imagen>
        <span class="apar-etiqueta">Tu imagen de fondo</span>
        <div class="apar-subir">
          ${s.imagen_url ? `<img class="apar-miniatura" src="${esc(s.imagen_url)}" alt="" />` : ''}
          <label class="btn btn-ghost btn-sm apar-subir-btn">
            <i class="fas fa-arrow-up-from-bracket"></i>
            ${s.imagen_url ? 'Cambiar imagen' : 'Elegir imagen'}
            <input type="file" accept="image/jpeg,image/png,image/webp" data-subir hidden />
          </label>
          ${s.imagen_url ? '<button class="btn btn-ghost btn-sm" data-quitar-img>Quitar</button>' : ''}
          <span class="apar-ayuda">JPG, PNG o WEBP · hasta 3 MB · se ve mejor apaisada</span>
        </div>
      </div>
    </div>
  </article>`;
}

function seccionApariencia() {
  return `
  <div class="admin-head">
    <div>
      <h1>Apariencia del sitio</h1>
      <p class="admin-sub">Cambia lo que ve un cliente sin tocar código. Se
         publica en cuanto guardas.</p>
    </div>
    <a class="btn btn-ghost btn-sm" href="index.html" target="_blank" rel="noopener">
      <i class="fas fa-arrow-up-right-from-square"></i> Ver la portada
    </a>
  </div>

  <div class="tabs-bar" id="aparTabs">
    <button class="tab-btn activo" data-tab="hero">Banners de la portada</button>
    <button class="tab-btn" data-tab="orden">Orden de los agentes</button>
  </div>

  <section data-panel="hero">
    <!-- La vista previa va ARRIBA: es lo primero que se mira al editar, y así
         no hay que bajar hasta la portada para saber cómo va quedando. -->
    <div class="apar-previa" id="aparPrevia"></div>

    <div class="admin-card">
      <div class="apar-barra">
        <p class="admin-sub">Los banners salen en este orden, uno tras otro.
           Los apagados no se publican.</p>
        <div>
          <button class="btn btn-ghost btn-sm" id="aparNuevoSlide">
            <i class="fas fa-plus"></i> Añadir banner</button>
          <button class="btn btn-acento btn-sm" id="aparGuardarHero">
            <i class="fas fa-floppy-disk"></i> Guardar</button>
        </div>
      </div>
      <div id="aparSlides"></div>
    </div>
  </section>

  <section class="admin-card oculto" data-panel="orden">
    <div class="apar-barra">
      <p class="admin-sub">Arrastra para acomodar. Este orden manda en la
         portada y en el directorio. Los que dejes sin puesto salen después,
         ordenados por destacado y calificación.</p>
      <div>
        <button class="btn btn-ghost btn-sm" id="aparLimpiarOrden">
          <i class="fas fa-rotate-left"></i> Quitar el orden manual</button>
        <button class="btn btn-acento btn-sm" id="aparGuardarOrden">
          <i class="fas fa-floppy-disk"></i> Guardar</button>
      </div>
    </div>

    <!-- Acomodo rápido + cómo se ve la lista. El selector deja la lista
         ordenada por un criterio y desde ahí se ajusta a mano; no guarda
         nada por sí solo. -->
    <div class="apar-herramientas">
      <label class="apar-ordenar">
        <span>Acomodar por</span>
        <select id="aparAcomodar" class="dir-select">
          <option value="">— elige un criterio —</option>
          ${ORDENES_PANEL.map((o) => `<option value="${o.clave}">${esc(o.txt)}</option>`).join('')}
          <option value="destacados">Destacados primero</option>
        </select>
      </label>
      <div class="apar-vista" role="group" aria-label="Cómo ver la lista">
        <button class="apar-vista-btn activo" data-vista="lista" title="Lista">
          <i class="fas fa-list"></i> Lista</button>
        <button class="apar-vista-btn" data-vista="mosaico" title="Mosaico">
          <i class="fas fa-grip"></i> Mosaico</button>
      </div>
    </div>

    <p class="apar-nota" id="aparNotaOrden"></p>

    <!-- Quién sale en la galería de la portada. El modo no se guarda en
         ningún sitio: si no hay nadie palomeado, rota sola. -->
    <div class="apar-portada" id="aparPortada">
      <label class="apar-aleatorio">
        <input type="checkbox" id="aparAleatorio" />
        <span>
          <strong>Aleatorio cada hora</strong>
          <small>Van rotando los 30 agentes: seis distintos cada hora, los
                 mismos para todo el que entre. Al marcarlo se borra la
                 selección de abajo.</small>
        </span>
      </label>
      <p class="apar-cuenta" id="aparCuenta"></p>
    </div>

    <ol class="apar-orden" id="aparOrden"></ol>
  </section>`;
}

const SECCIONES_DIRECTOR = {

  apariencia: seccionApariencia,

  dashboard() {
    const citas = citasDeEquipo();
    const mes = citas.filter((c) => c.fecha.slice(0, 7) === new Date().toISOString().slice(0, 7));
    const prima = AGENTES.reduce((s, a) => s + (a.num_citas || 0) * 1800, 0);
    const califProm = AGENTES.length
      ? AGENTES.reduce((s, a) => s + Number(a.calificacion || 0), 0) / AGENTES.length : 0;
    const maxCitas = Math.max(...AGENTES.map((a) => a.num_citas || 0), 1);

    return `
      <h1 class="admin-page-title">Panel del equipo</h1>
      <p class="admin-page-sub">Cómo va tu equipo este mes</p>

      <div class="kpi-grid">
        ${kpi('fa-calendar-check', 'Citas del mes', mes.length, `${citas.filter((c) => c.estado === 'pendiente').length} por confirmar`)}
        ${kpi('fa-users', 'Agentes activos', AGENTES.length, `${AGENTES.filter((a) => a.disponible).length} disponibles hoy`)}
        ${kpi('fa-star', 'Calificación', califProm.toFixed(2), 'promedio del equipo')}
        ${kpi('fa-clock', 'Reseñas por aprobar', RESENAS_MOD.length, 'esperando tu revisión', RESENAS_MOD.length ? 'alerta' : '')}
        ${kpi('fa-file-contract', 'Pólizas colocadas', AGENTES.reduce((s, a) => s + (a.num_citas || 0), 0), 'histórico')}
        ${kpi('fa-coins', 'Prima del equipo', '$' + (prima / 1000).toFixed(0) + 'k', 'estimada anual')}
      </div>

      <div class="graficas-grid">
        <section class="admin-card grafica-card">
          <h2>Citas por mes</h2>
          <p class="grafica-sub">Últimos 6 meses</p>
          <div class="grafica-lienzo"><canvas id="gCitasMes"></canvas></div>
        </section>

        <section class="admin-card grafica-card">
          <h2>En qué estado están</h2>
          <p class="grafica-sub">Todas las citas del equipo</p>
          <div class="grafica-lienzo"><canvas id="gEstados"></canvas></div>
        </section>

        <section class="admin-card grafica-card">
          <h2>Citas por agente</h2>
          <p class="grafica-sub">Quién está recibiendo la demanda</p>
          <div class="grafica-lienzo"><canvas id="gPorAgente"></canvas></div>
        </section>

        <section class="admin-card grafica-card">
          <h2>Ramos más solicitados</h2>
          <p class="grafica-sub">Lo que la gente viene a preguntar</p>
          <div class="grafica-lienzo"><canvas id="gRamos"></canvas></div>
        </section>
      </div>

      <div class="admin-cols">
        <section class="admin-card">
          <h2>Citas de hoy</h2>
          ${citas.filter((c) => esHoy(c.fecha)).length
            ? `<ul class="lista-citas">${citas.filter((c) => esHoy(c.fecha)).map(filaCita).join('')}</ul>`
            : '<p class="admin-vacio">Nadie tiene cita hoy.</p>'}
        </section>

        <section class="admin-card">
          <h2>Citas atendidas por agente</h2>
          <div class="barras">
            ${AGENTES.map((a) => `
              <div class="barra-fila">
                <div class="barra-cabeza">
                  <span>${esc(a.nombre)}</span><b>${a.num_citas || 0}</b>
                </div>
                <div class="barra-pista">
                  <div class="barra-relleno" style="width:${((a.num_citas || 0) / maxCitas * 100).toFixed(0)}%"></div>
                </div>
              </div>`).join('')}
          </div>
        </section>
      </div>

      <section class="admin-card">
        <h2>Próximas citas del equipo</h2>
        <ul class="lista-citas">
          ${citas.filter((c) => c.fecha >= hoyISO())
                 .sort((a, b) => a.fecha.localeCompare(b.fecha))
                 .slice(0, 6).map(filaCita).join('')}
        </ul>
      </section>`;
  },

  agentes() {
    const lista = ordenarAgentesPanel(AGENTES.slice(), ORDEN_AGENTES);
    const def = ORDENES_PANEL.find((o) => o.clave === ORDEN_AGENTES) || ORDENES_PANEL[0];
    return `
      <h1 class="admin-page-title">Agentes</h1>
      <p class="admin-page-sub">${AGENTES.length} en tu equipo · ${def.pie}</p>
      <div class="admin-acciones-top ag-barra">
        <label class="ag-orden-label" for="agOrden">Ordenar por</label>
        <select class="form-input ag-orden" id="agOrden">
          ${ORDENES_PANEL.map((o) => `<option value="${o.clave}"
             ${o.clave === ORDEN_AGENTES ? 'selected' : ''}>${o.txt}</option>`).join('')}
        </select>
        <button class="btn btn-acento btn-sm" onclick="abrirAltaAgente()">
          <i class="fas fa-plus"></i> Agregar agente
        </button>
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr>
            <th>Agente</th><th>Zona</th><th>Ramos</th><th class="col-num">Citas</th>
            <th class="col-num">Cartera</th><th>Calificación</th><th>Estado</th><th></th>
          </tr></thead>
          <tbody>
            ${lista.map((a) => `
              <tr data-agente="${esc(a.slug)}">
                <td>
                  <div class="table-name">
                    <img class="table-avatar" src="${esc(a.foto)}" alt="" />
                    <div>
                      <strong>${esc(a.nombre)}</strong>
                      <span class="table-sub">${esc(a.cedula || 'sin cédula')}</span>
                    </div>
                  </div>
                </td>
                <td>${esc(a.zona || '')}</td>
                <td>${(a.ramos || []).slice(0, 2).map((r) => `<span class="pill pill-sm">${esc((RAMOS[r] || {}).label)}</span>`).join(' ')}</td>
                <td class="col-num">${a.num_citas || 0}</td>
                <td class="col-num">${(() => {
                  const c = carteraDe(a);
                  return c.polizas
                    ? `${c.polizas}<br><span class="tabla-sub">${money(c.prima)}</span>`
                    : '<span class="tabla-sub">sin pólizas</span>';
                })()}</td>
                <td>
                  ${Number(a.num_resenas)
                    ? `${estrellas(a.calificacion)} ${Number(a.calificacion).toFixed(1)}
                       <span class="tabla-sub">${a.num_resenas} reseña${a.num_resenas === 1 ? '' : 's'}</span>`
                    : '<span class="tabla-sub">sin reseñas todavía</span>'}
                </td>
                <td>
                  ${a.suspended ? '<span class="pill pill-off">Suspendido</span>'
                    : a.activo === false ? '<span class="pill pill-off">Inactivo</span>'
                    : a.hidden ? '<span class="pill pill-warn">Oculto</span>' : ''}
                  ${a.disponible ? '<span class="pill pill-ok">Disponible</span>' : '<span class="pill pill-off">Ocupado</span>'}
                  ${a.verificado ? '' : '<span class="pill pill-warn">Sin verificar</span>'}
                </td>
                <td class="table-actions">
                  <a class="icon-btn" href="perfil.html?a=${esc(a.slug)}" title="Ver perfil público"><i class="fas fa-eye"></i></a>
                  ${(() => {
                    // Interruptores: hundidos mientras el estado está puesto,
                    // y el mismo botón lo quita.
                    const t1 = a.hidden ? 'Oculto del sitio. Pulsa para volver a mostrarlo' : 'Ocultar del sitio';
                    const t2 = a.suspended ? 'Suspendido. Pulsa para quitar la suspensión' : 'Suspender';
                    return `
                  <button class="icon-btn" data-accion="ocultar" title="${t1}" aria-label="${t1}"
                          aria-pressed="${!!a.hidden}"><i class="fas fa-eye-slash"></i></button>
                  <button class="icon-btn" data-accion="suspender" title="${t2}" aria-label="${t2}"
                          aria-pressed="${!!a.suspended}"><i class="fas fa-ban"></i></button>`;
                  })()}
                </td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <p class="admin-nota"><i class="fas fa-circle-info"></i> ${def.nota}</p>
      <p class="admin-nota">
        <b>Ocultar</b> saca al agente del sitio público pero sigue operando y recibiendo citas.
        <b>Suspender</b> lo saca de todo y registra desde cuándo, para saber qué cobrarle de afiliación.
      </p>`;
  },

  citas() {
    const citas = citasDeEquipo().sort((a, b) => b.fecha.localeCompare(a.fecha));
    const porEstado = (e) => citas.filter((c) => c.estado === e);
    return `
      <h1 class="admin-page-title">Citas del equipo</h1>
      <p class="admin-page-sub">${citas.length} en total</p>
      <div class="kpi-grid kpi-grid-4">
        ${kpi('fa-hourglass-half', 'Por confirmar', porEstado('pendiente').length, '', porEstado('pendiente').length ? 'alerta' : '')}
        ${kpi('fa-circle-check', 'Confirmadas', porEstado('confirmada').length)}
        ${kpi('fa-flag-checkered', 'Completadas', porEstado('completada').length)}
        ${kpi('fa-user-slash', 'No asistieron', porEstado('no_asistio').length, '', porEstado('no_asistio').length ? 'riesgo' : '')}
      </div>
      <section class="admin-card">
        <h2>Todas las citas</h2>
        <ul class="lista-citas">${citas.map(filaCita).join('')}</ul>
      </section>
      <p class="admin-nota">
        <i class="fas fa-lock"></i> El teléfono del cliente solo lo ve su agente y tú.
        El sitio público nunca lee esta tabla.
      </p>`;
  },

  resenas() {
    // Con base conectada salen de `resenas`; sin base, del respaldo demo.
    const aprobadas = DATOS_REALES_PANEL ? RESENAS_OK
      : Object.entries(RESENAS_DEMO).flatMap(([slug, rs]) => rs.map((r) => ({ ...r, agente: slug })));
    return `
      <h1 class="admin-page-title">Reseñas</h1>
      <p class="admin-page-sub">Nada se publica sin que tú lo apruebes</p>
      <div class="tabs-bar">
        <button class="tab-btn activo" data-tab="pend">Pendientes (${RESENAS_MOD.length})</button>
        <button class="tab-btn" data-tab="apro">Publicadas (${aprobadas.length})</button>
      </div>
      <div class="tab-panel activo" id="tab-pend">
        ${RESENAS_MOD.length ? RESENAS_MOD.map((r) => `
          <article class="resena-mod" data-resena="${esc(r.id)}">
            <div class="resena-mod-head">
              <div>
                <strong>${esc(r.autor)}</strong>
                <span class="table-sub">sobre ${esc(agentePorSlug(r.agente).nombre || r.agente)} · ${hace(r.dias)}</span>
              </div>
              <span class="pf-estrellas">${estrellas(r.calificacion)}</span>
            </div>
            <p>${esc(r.texto)}</p>
            <div class="resena-mod-btns">
              <button class="btn btn-acento btn-sm" data-mod="aprobar"><i class="fas fa-check"></i> Publicar</button>
              <button class="btn btn-ghost btn-sm" data-mod="rechazar"><i class="fas fa-times"></i> Rechazar</button>
            </div>
          </article>`).join('')
          : '<p class="admin-vacio">Nada pendiente. Todas revisadas.</p>'}
      </div>
      <div class="tab-panel" id="tab-apro">
        ${aprobadas.map((r) => `
          <article class="resena-mod">
            <div class="resena-mod-head">
              <div>
                <strong>${esc(r.autor)}</strong>
                <span class="table-sub">sobre ${esc(agentePorSlug(r.agente).nombre || r.agente)}</span>
              </div>
              <span class="pf-estrellas">${estrellas(r.calificacion)}</span>
            </div>
            <p>${esc(r.texto)}</p>
          </article>`).join('')}
      </div>`;
  },

  postulaciones() {
    const ETIQUETA = {
      nueva:      { txt: 'Nueva',      clase: 'pill-warn' },
      contactado: { txt: 'Contactado', clase: 'pill-acento' },
      aceptado:   { txt: 'Aceptado',   clase: 'pill-ok' },
    };
    if (!POSTULACIONES.length) return `
      <h1 class="admin-page-title">Postulaciones</h1>
      <p class="admin-page-sub">Agentes que quieren entrar a tu equipo</p>
      <p class="admin-vacio">Ninguna postulación pendiente. Llegan del formulario de
        <a href="unete.html" target="_blank" rel="noopener">Únete</a>.</p>`;

    return `
      <h1 class="admin-page-title">Postulaciones</h1>
      <p class="admin-page-sub">${POSTULACIONES.length} esperando respuesta</p>
      ${POSTULACIONES.map((p) => {
        const e = ETIQUETA[p.estado] || { txt: p.estado, clase: 'pill-off' };
        return `
        <article class="admin-card postulacion" data-post="${esc(p.id)}">
          <div class="resena-mod-head">
            <div>
              <strong>${esc(p.nombre)}</strong>
              <span class="table-sub">${esc(p.ciudad || '')}${p.experiencia ? ' · ' + esc(p.experiencia) : ''}</span>
            </div>
            <div class="post-pills">
              <span class="pill ${e.clase} pill-sm">${e.txt}</span>
              ${p.cedula ? `<span class="pill pill-ok pill-sm">Céd. ${esc(p.cedula)}</span>`
                         : '<span class="pill pill-warn pill-sm">Sin cédula</span>'}
            </div>
          </div>
          ${(p.ramos || []).length ? `<p class="post-ramos">${p.ramos.map((r) =>
            `<span class="pill pill-sm">${esc((RAMOS[r] || {}).label || r)}</span>`).join(' ')}</p>` : ''}
          <p>${esc(p.mensaje || '')}</p>
          <div class="resena-mod-btns">
            <a class="btn btn-wa btn-sm" data-post-accion="contactado"
               href="${esc(waLink(p.whatsapp, `Hola ${p.nombre}, vi tu postulación a Vaxti.`))}"
               target="_blank" rel="noopener">
              <i class="fab fa-whatsapp"></i> Contactar
            </a>
            <button class="btn btn-acento btn-sm" data-post-accion="aceptado">
              <i class="fas fa-check"></i> Aceptar
            </button>
            <button class="btn btn-ghost btn-sm" data-post-accion="rechazado">Descartar</button>
          </div>
        </article>`;
      }).join('')}
      <p class="admin-nota"><i class="fas fa-circle-info"></i>
        Aceptar solo marca la postulación: dar de alta al agente es aparte, en
        <b>Agentes</b>, porque además hay que crearle su cuenta de acceso.</p>`;
  },

  ingresos() {
    // Antes esto era `num_citas * 1800` con 12% fijo: números inventados
    // presentados como ingresos del equipo. Ahora sale de `polizas`, que es
    // donde está el dato real, con la comisión que trae cada póliza.
    if (!CARTERA.cargado) {
      cargarCartera().then(() => { const m = $('#pdMain'); if (m) m.innerHTML = SECCIONES_DIRECTOR.ingresos(); });
      return '<p class="admin-vacio"><i class="fas fa-spinner fa-spin"></i> Cargando pólizas…</p>';
    }
    if (CARTERA.error) return `
      <h1 class="admin-page-title">Ingresos</h1>
      <p class="admin-vacio">${esc(CARTERA.error)}</p>`;

    const vivas = CARTERA.polizas.filter((p) => p.estatus === 'activa' || p.estatus === 'por_vencer');
    if (!vivas.length) return `
      <h1 class="admin-page-title">Ingresos</h1>
      <p class="admin-page-sub">Sale de las pólizas capturadas</p>
      <p class="admin-vacio">Todavía no hay pólizas. Cárgalas desde
        <b>Cartera → Importar de Excel</b> y estos números se llenan solos.</p>`;

    const porAgente = new Map();
    vivas.forEach((p) => {
      const k = p.agente_nombre || '—';
      if (!porAgente.has(k)) porAgente.set(k, { nombre: k, polizas: 0, prima: 0, comision: 0 });
      const f = porAgente.get(k);
      f.polizas += 1;
      f.prima   += Number(p.prima_anual || 0);
      f.comision += Number(p.prima_anual || 0) * Number(p.comision_pct || 0) / 100;
    });
    const filas = [...porAgente.values()].sort((a, b) => b.prima - a.prima);
    const prima = filas.reduce((s, f) => s + f.prima, 0);
    const comision = filas.reduce((s, f) => s + f.comision, 0);
    const pctReal = prima ? (comision / prima * 100) : 0;

    return `
      <h1 class="admin-page-title">Ingresos</h1>
      <p class="admin-page-sub">De las ${vivas.length} pólizas vigentes del equipo</p>
      <div class="kpi-grid kpi-grid-4">
        ${kpi('fa-coins', 'Prima bajo gestión', money(prima), 'anual, pólizas vigentes')}
        ${kpi('fa-percent', 'Comisión', money(comision), `${pctReal.toFixed(1)}% promedio real`)}
        ${kpi('fa-users', 'Agentes con cartera', filas.length, `de ${AGENTES.length}`)}
        ${kpi('fa-chart-line', 'Prima promedio', money(prima / vivas.length), 'por póliza')}
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Agente</th><th class="col-num">Pólizas</th>
            <th class="col-num">Prima anual</th><th class="col-num">Comisión</th>
            <th class="col-num">% medio</th></tr></thead>
          <tbody>${filas.map((f) => `
            <tr><td><strong>${esc(f.nombre)}</strong></td>
            <td class="col-num">${f.polizas}</td>
            <td class="col-num">${money(f.prima)}</td>
            <td class="col-num">${money(f.comision)}</td>
            <td class="col-num">${f.prima ? (f.comision / f.prima * 100).toFixed(1) : '0.0'}%</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
      <p class="admin-nota"><i class="fas fa-circle-info"></i>
        Es la comisión sobre prima anual de las pólizas vigentes, con el
        porcentaje que trae cada una. No incluye lo ya cobrado ni las pólizas
        canceladas o no renovadas.</p>`;
  },

  afiliacion() {
    if (!AFILIACION.cargado) {
      cargarAfiliacion().then(() => {
        const m = $('#pdMain');
        if (m) { m.innerHTML = SECCIONES_DIRECTOR.afiliacion(); activarAfiliacion(); }
      });
      return '<p class="admin-vacio"><i class="fas fa-spinner fa-spin"></i> Cargando…</p>';
    }
    if (AFILIACION.error) return `
      <h1 class="admin-page-title">Afiliación</h1>
      <p class="admin-vacio">${esc(AFILIACION.error)}</p>`;

    const hoy = new Date();
    const inicioMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    const diasDelMes = Math.round((hoy - inicioMes) / 86400000) + 1;

    const filas = AFILIACION.filas.map((a) => {
      const alta = a.created_at ? new Date(a.created_at) : null;
      const desdeMes = alta && alta > inicioMes ? alta : inicioMes;
      const susp = diasSuspendidoEnMes(a, inicioMes, hoy);
      const facturables = Math.max(0,
        Math.round((hoy - desdeMes) / 86400000) + 1 - susp);
      return { ...a, alta, susp, facturables };
    });

    // Oculto sigue contando como publicado para el cobro: el agente sigue
    // operando y recibiendo citas, solo no aparece en el directorio. Lo único
    // que descuenta días es suspender.
    const publicados = filas.filter((f) => !f.suspended && f.activo).length;
    const suspendidos = filas.filter((f) => f.suspended).length;
    const totalFacturable = filas.reduce((s, f) => s + f.facturables, 0);

    return `
      <h1 class="admin-page-title">Afiliación</h1>
      <p class="admin-page-sub">Cuántos días estuvo publicado cada agente este mes</p>

      <div class="kpi-grid kpi-grid-4">
        ${kpi('fa-users', 'Publicados hoy', publicados, `de ${filas.length} en el equipo`)}
        ${kpi('fa-ban', 'Suspendidos', suspendidos, 'fuera del sitio',
              suspendidos ? 'alerta' : '')}
        ${kpi('fa-calendar-day', 'Días facturables', totalFacturable, `del ${1} al ${diasDelMes} de este mes`)}
        ${kpi('fa-hourglass-half', 'Días no facturables', filas.reduce((s, f) => s + f.susp, 0), 'por suspensión')}
      </div>

      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr>
            <th>Agente</th><th>Plan</th><th>En el equipo desde</th>
            <th class="col-num">Días publicado</th><th class="col-num">Días suspendido</th>
            <th>Estado</th>
          </tr></thead>
          <tbody>
            ${filas.map((f) => `
              <tr data-afil="${esc(f.id)}">
                <td><strong>${esc(f.nombre)}</strong></td>
                <td>
                  <select class="form-input afil-plan" data-agente-id="${esc(f.id)}">
                    ${PLANES.map((p) => `<option value="${p.clave}"
                      ${p.clave === (f.plan || 'beta') ? 'selected' : ''}>${p.txt}</option>`).join('')}
                  </select>
                </td>
                <td>${f.alta ? fechaCorta(fechaISO(f.alta)) +
                      ' ' + f.alta.getFullYear() : '—'}</td>
                <td class="col-num">${f.facturables}</td>
                <td class="col-num">${f.susp
                    ? `<span class="pill pill-warn pill-sm">${f.susp}</span>` : '0'}</td>
                <td><span class="pill ${f.suspended || !f.activo ? 'pill-off'
                      : f.hidden ? 'pill-warn' : 'pill-ok'} pill-sm">
                      ${f.suspended ? 'Suspendido' : !f.activo ? 'Inactivo'
                        : f.hidden ? 'Oculto' : 'Publicado'}</span></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div id="afilAviso"></div>

      <p class="admin-nota"><i class="fas fa-circle-info"></i>
        Se cuentan días, no dinero: <b>el precio de la afiliación todavía no
        está definido</b>. Lo que sí queda registrado es cuántos días estuvo
        publicado cada quien, que es sobre lo que se cobrará cuando haya
        precio. Suspender a alguien descuenta esos días automáticamente;
        ocultarlo no, porque sigue recibiendo citas.</p>`;
  },

  // El Director ve la cartera de todo su equipo — con la columna de agente.
  cartera() { return seccionCartera(true); },
  equipo()  { return seccionEquipo(); },

  config() {
    const u = MI_USUARIO || {};
    return `
      <h1 class="admin-page-title">Configuración</h1>
      <p class="admin-page-sub">Tu acceso, tus datos y los del sitio</p>

      <section class="admin-card">
        <h2>Tu acceso</h2>
        <p class="modal-texto">Con esto entras al panel. Es lo único que se
          valida al iniciar sesión.</p>
        <div class="cfg-dato">
          <div>
            <span class="form-label">Correo de acceso</span>
            <b id="cfgCorreoActual">${esc(CORREO_ACCESO || '—')}</b>
          </div>
          <button class="btn btn-ghost btn-sm" onclick="abrirCambioCorreo()">
            <i class="fas fa-envelope"></i> Cambiar
          </button>
        </div>
        <div class="cfg-dato">
          <div>
            <span class="form-label">Contraseña</span>
            <b>••••••••</b>
          </div>
          <button class="btn btn-ghost btn-sm" onclick="abrirCambioPassword()">
            <i class="fas fa-key"></i> Cambiar
          </button>
        </div>
      </section>

      <section class="admin-card">
        <h2>Tus datos</h2>
        <p class="modal-texto">Cómo apareces dentro del panel. El correo de aquí
          es de contacto: <b>no</b> sirve para iniciar sesión.</p>
        <div class="form-group">
          <label class="form-label" for="cfgNombre">Nombre</label>
          <input class="form-input" id="cfgNombre" value="${esc(u.nombre || '')}" />
        </div>
        <div class="imp-mapeo">
          <div class="form-group">
            <label class="form-label" for="cfgEmail">Correo de contacto</label>
            <input class="form-input" id="cfgEmail" type="email" value="${esc(u.email || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="cfgTel">Teléfono</label>
            <input class="form-input" id="cfgTel" value="${esc(u.telefono || '')}" />
          </div>
        </div>
        <button class="btn btn-acento btn-sm" id="cfgGuardarDatos">
          <i class="fas fa-floppy-disk"></i> Guardar
        </button>
        <div id="cfgAvisoDatos"></div>
      </section>

      <section class="admin-card">
        <h2>El sitio</h2>
        <p class="modal-texto">Estos datos son parte de la configuración del sitio,
          no de tu cuenta: cambiarlos requiere publicar una nueva versión. Si
          necesitas ajustar alguno, pídelo a quien administra el sistema.</p>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <tbody>
              <tr><td>Marca</td><td><b>${esc(CONFIG.MARCA)} ${esc(CONFIG.SUBMARCA || '')}</b></td></tr>
              <tr><td>Aseguradora</td><td><b>${esc(CONFIG.ASEGURADORA || '—')}</b></td></tr>
              <tr><td>Ciudad</td><td><b>${esc(CONFIG.CIUDAD)}</b></td></tr>
              <tr><td>WhatsApp central</td><td><b>+${esc(CONFIG.WHATSAPP_CENTRAL)}</b></td></tr>
            </tbody>
          </table>
        </div>
      </section>`;
  },
};

function kpi(icono, etiqueta, valor, pie, tono) {
  return `<div class="kpi-card ${tono || ''}">
    <div class="kpi-icon"><i class="fas ${icono}"></i></div>
    <div>
      <div class="kpi-label">${esc(etiqueta)}</div>
      <div class="kpi-value">${esc(valor)}</div>
      ${pie ? `<div class="kpi-delta">${esc(pie)}</div>` : ''}
    </div>
  </div>`;
}

function filaCita(c) {
  const e = ETIQUETA_ESTADO[c.estado] || { txt: c.estado, clase: '' };
  const m = MODALIDADES[c.modalidad] || { label: c.modalidad, icono: 'fa-circle' };
  return `
    <li class="cita-item">
      <div class="cita-fecha">
        <span class="cita-dia">${fechaCorta(c.fecha)}</span>
        <span class="cita-hora">${esc(c.hora)}</span>
      </div>
      <div class="cita-cuerpo">
        <strong>${esc(c.cliente)}</strong>
        <span class="table-sub">
          <i class="fas ${m.icono}"></i> ${esc(m.label)} ·
          ${esc((RAMOS[c.ramo] || {}).label || c.ramo)}
          ${c.ag && c.ag.nombre ? ' · ' + esc(c.ag.nombre) : ''}
        </span>
        ${c.mensaje ? `<span class="cita-msg">“${esc(c.mensaje)}”</span>` : ''}
        ${c.contexto ? `<div class="cita-contexto">
          <b><i class="fas fa-comments"></i> Lo que contó antes de agendar${
            c.urgencia === 'pronto' ? ' · corre prisa' : ''}</b>
          ${esc(c.contexto)}
        </div>` : ''}
      </div>
      <div class="cita-lado">
        <span class="pill ${e.clase}">${esc(e.txt)}</span>
        <a class="icon-btn" href="${esc(waLink(c.wa, `Hola ${c.cliente}, te escribo por tu cita.`))}"
           target="_blank" rel="noopener" title="WhatsApp"><i class="fab fa-whatsapp"></i></a>
      </div>
    </li>`;
}

function activarModeracion() {
  $$('.tabs-bar .tab-btn').forEach((b) => b.addEventListener('click', () => {
    $$('.tabs-bar .tab-btn').forEach((x) => x.classList.toggle('activo', x === b));
    $$('.tab-panel').forEach((p) => p.classList.toggle('activo', p.id === 'tab-' + b.dataset.tab));
  }));

  $$('[data-mod]').forEach((b) => b.addEventListener('click', async () => {
    const art = b.closest('.resena-mod');
    const id = art.dataset.resena;
    const aprobar = b.dataset.mod === 'aprobar';
    art.querySelectorAll('button').forEach((x) => { x.disabled = true; });
    art.style.opacity = '.5';

    if (!window.sbClient || !DATOS_REALES_PANEL) {
      showToast(aprobar ? 'Publicada. En demo no se guarda.' : 'Rechazada. En demo no se guarda.');
      return;
    }
    try {
      // `rechazada` existe para que lo descartado no vuelva a la cola: el
      // Director solo tiene `grant update` sobre resenas, no puede borrarlas.
      const { error } = await sbClient.from('resenas')
        .update(aprobar ? { aprobada: true } : { rechazada: true })
        .eq('id', id);
      if (error) throw error;
      art.remove();
      // El trigger `resenas_recalcular` ya actualizó calificación y num_resenas
      // del agente; hay que releer para que el resto del panel no mienta.
      await Promise.all([cargarAgentes(), cargarDatosDirector({ demo: false })]);
      showToast(aprobar ? 'Publicada. Ya se ve en su perfil.' : 'Descartada.');
      const badge = $('#pdBadgeResenas');
      if (badge) badge.textContent = RESENAS_MOD.length || '';
    } catch (e) {
      art.style.opacity = '1';
      art.querySelectorAll('button').forEach((x) => { x.disabled = false; });
      showToast('No se pudo guardar: ' + (e.message || 'error'));
    }
  }));
}

function activarGestionAgentes() {
  $$('[data-accion]').forEach((b) => b.addEventListener('click', async () => {
    const fila = b.closest('tr');
    const slug = fila.dataset.agente;
    const ag = AGENTES.find((a) => a.slug === slug);
    const nombre = fila.querySelector('strong').textContent;
    const accion = b.dataset.accion;

    if (!window.sbClient || !ag || !ag.id) {
      fila.style.opacity = accion === 'suspender' ? '.4' : '.7';
      showToast('En demo no se guarda.');
      return;
    }

    // Se alterna: el mismo botón oculta y vuelve a mostrar. Para eso hay que
    // saber cómo está AHORA, y la vista no lo trae: lo pone
    // `sumarEstadoAgentes()`. Antes se leía de la vista, salía siempre
    // `undefined` y el botón solo sabía ocultar, así que un agente recién dado
    // de alta —que entra oculto— no había forma de publicarlo.
    const campo = accion === 'ocultar' ? 'hidden' : 'suspended';
    if (typeof ag[campo] !== 'boolean') {
      showToast(`No se pudo leer el estado de ${nombre}. Recarga la página e inténtalo de nuevo.`, 'error');
      return;
    }
    const activando = !ag[campo];
    const parche = accion === 'ocultar'
      ? { hidden: activando }
      : { suspended: activando, suspended_from: activando ? hoyISO() : null };

    b.disabled = true;
    try {
      // Con `.select()` para comprobar que se guardó: un update que el RLS no
      // deja hacer no da error, devuelve cero filas; y el trigger de campos
      // protegidos deja el valor viejo sin avisar.
      const { data, error } = await sbClient.from('agentes').update(parche)
        .eq('id', ag.id).select('id, hidden, suspended');
      if (error) throw error;
      if (!data || !data.length || data[0][campo] !== activando) {
        throw new Error('la base no aceptó el cambio. Sal y vuelve a entrar al panel');
      }
      await cargarAgentes();
      // Repinta por el mismo camino que la navegación, para no perder el
      // selector de orden ni el orden que el Director tenía elegido.
      repintarAgentes();

      // Quitar un estado no basta si el otro sigue puesto: se dice. Los textos
      // hablan de «su perfil» para no tener que adivinar el género de nadie.
      const ahora = AGENTES.find((a) => a.id === ag.id) || {};
      const sigueFuera = !activando && !estaPublicado(ahora);
      const porque = ahora.suspended ? 'sigue suspendido'
        : ahora.activo === false ? 'está dado de baja' : 'sigue oculto';
      const fuera = `todavía no aparece en el sitio: su perfil ${porque}.`;
      // Oculto no recibe citas nuevas por el sitio —su enlace dice «No
      // encontramos ese agente»—, pero sigue entrando a su panel.
      showToast(accion === 'ocultar'
        ? (activando
          ? (ahora.suspended
            ? `Listo: cuando se quite la suspensión, el perfil de ${nombre} seguirá oculto.`
            : `${nombre} ya no aparece en el sitio. Sigue pudiendo entrar a su panel y atender sus citas.`)
          : sigueFuera ? `Listo, pero ${nombre} ${fuera}`
          : `${nombre} vuelve a aparecer en el sitio.`)
        : (activando ? `Suspensión puesta: ${nombre} queda fuera del sitio y sin agenda.`
          : sigueFuera ? `Se quitó la suspensión, pero ${nombre} ${fuera}`
          : `Se quitó la suspensión: ${nombre} vuelve a aparecer en el sitio.`));
    } catch (e) {
      b.disabled = false;
      showToast('No se pudo guardar: ' + (e.message || 'error'));
    }
  }));
}

function activarPostulaciones() {
  $$('[data-post-accion]').forEach((b) => b.addEventListener('click', async () => {
    const art = b.closest('.postulacion');
    const id = art.dataset.post;
    const estado = b.dataset.postAccion;
    if (!window.sbClient || !DATOS_REALES_PANEL) { showToast('En demo no se guarda.'); return; }
    try {
      const { error } = await sbClient.from('postulaciones').update({ estado }).eq('id', id);
      if (error) throw error;
      await cargarDatosDirector({ demo: false });
      const main = $('#pdMain');
      if (main) { main.innerHTML = SECCIONES_DIRECTOR.postulaciones(); activarPostulaciones(); }
      const badge = $('#pdBadgePost');
      if (badge) badge.textContent = POSTULACIONES.filter((p) => p.estado === 'nueva').length || '';
      showToast(estado === 'aceptado' ? 'Marcada como aceptada.'
              : estado === 'rechazado' ? 'Descartada.' : 'Marcada como contactada.');
    } catch (e) {
      showToast('No se pudo guardar: ' + (e.message || 'error'));
    }
  }));
}

/* ===========================================================================
   15. Panel del Agente (panel-agente.html)
   =========================================================================== */
let YO_AGENTE = null;
let DISPONIBLE = true;

/* Mi fila en `usuarios`. Es la que llevan `clientes.agente_id`,
   `polizas.agente_id` y `actividad.agente_id`, así que hace falta para
   escribir cualquier cosa de cartera. NO sale de la vista pública. */
let MI_USUARIO_ID = null;

/* `AGENTES` viene de `v_agentes_publico`, que a propósito no expone
   `usuario_id`: es una vista pública y filtrar por ahí lo publicaría. Para
   saber cuál de los agentes soy hay que preguntarle a la tabla `agentes` con
   la sesión abierta; el RLS deja leer la propia fila.

   Antes esto se resolvía con `AGENTES.find(a => a.usuario_id === ...)`, que
   nunca encontraba nada porque esa columna no existe en la vista, y caía en
   `AGENTES[0]`: cualquier agente que entrara veía el panel del primero. */
async function identificarAgente(sesion) {
  if (sesion.demo) { MI_USUARIO_ID = null; return AGENTES[0]; }
  MI_USUARIO_ID = sesion.usuario.id;
  if (!window.sbClient) return AGENTES[0];
  try {
    const { data, error } = await sbClient
      .from('agentes').select('*').eq('usuario_id', sesion.usuario.id).maybeSingle();
    if (error) throw error;
    if (!data) return AGENTES[0];
    // Se combina con la fila de la vista, que trae los agregados ya calculados
    // (num_citas, num_resenas, ramos…) que la tabla no tiene.
    return Object.assign({}, AGENTES.find((a) => a.id === data.id) || {}, data);
  } catch (e) {
    console.warn('No se pudo identificar al agente:', e.message);
    return AGENTES[0];
  }
}

async function initPanelAgente() {
  const main = $('#paMain');
  if (!main) return;

  const sesion = await guardPanel('agente');
  if (!sesion) return;

  YO_AGENTE = await identificarAgente(sesion);
  MI_USUARIO = sesion.usuario;
  DISPONIBLE = !!YO_AGENTE.disponible;

  await Promise.all([cargarDatosAgente(sesion), cargarCorreoAcceso()]);

  $('#paQuien').innerHTML = `<b>${esc(YO_AGENTE.nombre)}</b>${sesion.demo ? ' · demo' : ''}`;
  $('#paVerPerfil').href = `perfil.html?a=${encodeURIComponent(YO_AGENTE.slug)}`;

  // Perfil completo: se cuenta lo que de verdad falta, no un número inventado.
  const campos = [YO_AGENTE.foto, YO_AGENTE.descripcion, YO_AGENTE.cedula,
                  YO_AGENTE.zona, (YO_AGENTE.ramos || []).length,
                  (YO_AGENTE.modalidades || []).length, YO_AGENTE.whatsapp,
                  YO_AGENTE.titulo];
  const pct = Math.round(campos.filter(Boolean).length / campos.length * 100);

  $('#paMini').innerHTML = `
    <img src="${esc(YO_AGENTE.foto)}" alt="" />
    <strong>${esc(YO_AGENTE.nombre)}</strong>
    <span>${esc(YO_AGENTE.zona || '')}</span>
    <div class="mini-progreso"><div style="width:${pct}%"></div></div>
    <small>${pct}% del perfil completo</small>`;

  const porConfirmar = misCitasDeHoy().filter((c) => c.estado === 'pendiente').length;
  $('#paBadgeCitas').textContent = porConfirmar || '';

  pintarToggle();
  [$('#paToggle'), $('#paToggleMovil')].forEach((b) =>
    b && b.addEventListener('click', async () => {
      // Se pinta primero para que responda al instante; si la base rechaza el
      // cambio se regresa, en vez de mostrar un estado que no es cierto.
      const antes = DISPONIBLE;
      DISPONIBLE = !DISPONIBLE;
      pintarToggle();
      if (await guardarDisponible(DISPONIBLE)) {
        showToast(DISPONIBLE
          ? 'Ahora apareces como disponible en el directorio.'
          : 'Ya no apareces como disponible. Tu perfil sigue publicado.');
      } else {
        DISPONIBLE = antes;
        pintarToggle();
      }
    }));

  const ir = (sec) => {
    $$('.admin-nav-item[data-sec], .panel-bottom-nav-item[data-sec]')
      .forEach((b) => b.classList.toggle('activo', b.dataset.sec === sec));
    main.innerHTML = (SECCIONES_AGENTE[sec] || (() => '<p>Sección en construcción.</p>'))();
    main.scrollTop = 0;

    // Enganchar lo que ya está pintado…
    activarPanelAgente(sec);
    if (sec === 'contenido') activarTabsCitas();

    // …y traer lo que aún no se ha cargado. Cada sección se pide una sola vez;
    // al volver, ya está en memoria y solo se reenganchan los eventos.
    if (sec === 'cartera') entrarACartera(() => { main.innerHTML = seccionCartera(false); activarTabsCartera(); });
    // «Mi día» enseña las pólizas por vencer y los recibos por cobrar: la
    // cartera se pide desde aquí y no hasta entrar a «Mi cartera». Al llegar,
    // solo se repintan esos bloques.
    if (sec === 'inicio' && !CARTERA.cargado && window.sbClient) cargarCartera().then(repintarMiDia);
    if (sec === 'clientes'  && !CLIENTES.cargado)  cargarClientes().then(repintarClientes);
    if (sec === 'actividad' && !ACTIVIDAD.cargado) {
      cargarActividad().then(() => { main.innerHTML = seccionActividad(); activarActividad(); });
    }
  };

  $$('[data-sec]').forEach((b) => {
    if (b.tagName === 'A') return;
    b.addEventListener('click', () => ir(b.dataset.sec));
  });

  // En móvil la barra lateral se oculta y el menú inferior solo lleva cuatro
  // secciones; «Más» abre el resto.
  initMasSecciones(ir);

  if (sesion.demo) {
    // Fuera del grid, por la misma razón que en el panel del Director.
    $('.admin-layout').insertAdjacentHTML('beforebegin', `
      <div class="demo-cinta">
        <i class="fas fa-flask"></i> Modo demo — datos ficticios. Nada se guarda.
      </div>`);
  }

  ir('inicio');
}

function pintarToggle() {
  const on = DISPONIBLE;
  [['#paToggle', '#paToggleTxt'], ['#paToggleMovil', '#paToggleMovilTxt']].forEach(([b, t]) => {
    const btn = $(b);
    if (!btn) return;
    btn.classList.toggle('off', !on);
    btn.setAttribute('aria-pressed', String(on));
    $(t).textContent = b === '#paToggle' ? (on ? 'Disponible' : 'No disponible') : (on ? 'Sí' : 'No');
  });
  const barra = $('#paBarraTxt');
  if (barra) barra.textContent = on ? 'Estás disponible para citas' : 'No apareces como disponible';
}

const SECCIONES_AGENTE = {

  inicio() {
    const mias = misCitasDeHoy();
    const prox = mias.filter((c) => c.fecha >= hoyISO());
    // Reseñas propias de la base; sin conexión, el respaldo demo.
    const todas = DATOS_REALES_AGENTE ? MIS_RESENAS
      : (RESENAS_DEMO[YO_AGENTE.slug] || []).map((r) => ({ ...r, aprobada: true }));
    const resenas = todas.filter((r) => r.aprobada);
    const porAprobar = todas.filter((r) => !r.aprobada && !r.rechazada).length;
    return `
      <h1 class="admin-page-title">Hola, ${esc(YO_AGENTE.nombre.split(' ')[0])}</h1>
      <p class="admin-page-sub">Esto es lo que tienes por delante</p>
      ${tarjetaMiPerfil()}
      <div class="kpi-grid">
        ${kpi('fa-calendar-check', 'Próximas citas', prox.length, `${mias.filter((c) => c.estado === 'pendiente').length} por confirmar`, prox.length ? 'alerta' : '')}
        ${kpi('fa-calendar-check', 'Citas atendidas', YO_AGENTE.num_citas || 0, 'histórico')}
        ${kpi('fa-star', 'Tu calificación', Number(YO_AGENTE.calificacion).toFixed(1), `${resenas.length} reseñas`)}
        ${kpi('fa-comment-dots', 'Reseñas publicadas', resenas.length, 'visibles en tu perfil')}
        ${kpi('fa-clock', 'Reseñas por aprobar', porAprobar, 'las revisa tu director', porAprobar ? 'alerta' : '')}
        <div class="kpi-slot" id="paKpiPolizas">${kpiPolizasMes()}</div>
      </div>
      <section class="admin-card">
        <h2>Tus próximas citas</h2>
        ${prox.length ? `<ul class="lista-citas">${prox.map(filaCitaAgente).join('')}</ul>`
                      : '<p class="admin-vacio">Sin citas próximas. Buen momento para prospectar.</p>'}
      </section>
      ${window.sbClient ? `<section class="admin-card" id="paVencen">
        <h2>Pólizas por vencer</h2>
        <p class="grafica-sub">Lo vencido sin renovar y lo que vence en los próximos ${DIAS_VENCEN_HOY} días.
          «Recordar» te abre WhatsApp con el mensaje listo.</p>
        <div id="paVencenCuerpo">${bloqueVencenHoy()}</div>
      </section>
      <section class="admin-card${CARTERA.cargado && !CARTERA.error && hayRecibos() ? '' : ' oculto'}" id="paRecibos">
        <h2>Recibos por cobrar</h2>
        <p class="grafica-sub">De las pólizas que se pagan por mes, trimestre o semestre: los vencidos
          sin marcar como pagados y los de los próximos ${DIAS_VENCEN_HOY} días. Si un recibo no se
          paga a tiempo, la póliza deja de cubrir.</p>
        <div id="paRecibosCuerpo">${bloqueRecibosHoy()}</div>
      </section>` : ''}
      <section class="admin-card">
        <h2>Lo último que dijeron de ti</h2>
        ${resenas.length ? `<ul class="pf-resenas">${resenas.slice(0, 3).map((r) => `
          <li>
            <div class="pf-resena-head"><strong>${esc(r.autor)}</strong>
              <span class="pf-estrellas">${estrellas(r.calificacion)}</span></div>
            <p>${esc(r.texto)}</p>
          </li>`).join('')}</ul>` : '<p class="admin-vacio">Todavía sin reseñas publicadas.</p>'}
      </section>`;
  },

  citas() {
    const mias = misCitasDeHoy();
    const hoy = hoyISO();
    const grupo = {
      prox: mias.filter((c) => c.fecha >= hoy && c.estado !== 'pendiente'),
      conf: mias.filter((c) => c.estado === 'pendiente'),
      hist: mias.filter((c) => c.fecha < hoy),
    };
    return `
      <h1 class="admin-page-title">Mis citas</h1>
      <div class="tabs-bar">
        <button class="tab-btn activo" data-tab="prox">Próximas (${grupo.prox.length})</button>
        <button class="tab-btn" data-tab="conf">Por confirmar (${grupo.conf.length})</button>
        <button class="tab-btn" data-tab="hist">Historial (${grupo.hist.length})</button>
      </div>
      ${Object.entries(grupo).map(([k, lista], i) => `
        <div class="tab-panel ${i === 0 ? 'activo' : ''}" id="tab-${k}">
          ${lista.length ? `<ul class="lista-citas">${lista.map(filaCitaAgente).join('')}</ul>`
                         : '<p class="admin-vacio">Nada por aquí.</p>'}
        </div>`).join('')}`;
  },

  agenda() {
    // La rejilla mostraba «Lun–Sáb» en abstracto, pero `disponibilidad` guarda
    // FECHAS concretas (fecha + hora_ini). Eran dos cosas distintas y por eso
    // nada se podía guardar. Ahora la rejilla ES la semana real: cada casilla
    // corresponde exactamente a una fila de la tabla.
    const horas = HORAS_AGENDA;
    const dias = diasDeLaSemana(SEMANA_OFFSET);
    const hoy = hoyISO();
    const abierta = (fecha, hora) => {
      const f = MI_AGENDA.find((d) => d.fecha === fecha && String(d.hora_ini).slice(0, 5) === hora);
      return f ? f.disponible : false;
    };

    // Una cita ya agendada en esa franja. Se muestra encima de la casilla: de
    // nada sirve saber que el horario está abierto si no se ve quién viene.
    // Las canceladas no cuentan: ese hueco volvió a estar libre.
    const citaEn = (fecha, hora) => misCitasDeHoy().find((c) =>
      c.fecha === fecha && c.hora === hora && c.estado !== 'cancelada');

    return `
      <h1 class="admin-page-title">Disponibilidad</h1>
      <p class="admin-page-sub">Toca una casilla para abrir o cerrar ese horario</p>

      <div class="admin-acciones-top semana-nav">
        <button class="btn btn-ghost btn-sm" data-semana="-1" ${SEMANA_OFFSET <= 0 ? 'disabled' : ''}>
          <i class="fas fa-chevron-left"></i> <span class="rotulo">Semana anterior</span>
        </button>
        <b class="semana-titulo">${rotuloSemana(dias)}</b>
        <button class="btn btn-ghost btn-sm" data-semana="1">
          <span class="rotulo">Siguiente</span> <i class="fas fa-chevron-right"></i>
        </button>
      </div>

      <section class="admin-card">
        <div class="semana-grid" style="grid-template-columns: 60px repeat(${dias.length}, 1fr)">
          <div></div>
          ${dias.map((d) => `<div class="semana-cab ${d.iso === hoy ? 'es-hoy' : ''}">
              ${d.dia}<span class="semana-num">${d.num}</span></div>`).join('')}
          ${horas.map((h) => `
            <div class="semana-hora">${h}</div>
            ${dias.map((d) => {
              const pasado = d.iso < hoy;
              const cita = citaEn(d.iso, h);
              // Con cita agendada la casilla no se puede cerrar: el cliente ya
              // tiene el compromiso. Para librarla hay que cancelar la cita en
              // Mis citas, y así queda claro que hay alguien a quien avisarle.
              const e = cita ? (ETIQUETA_ESTADO[cita.estado] || { txt: cita.estado }) : null;
              if (cita) return `<button class="semana-celda con-cita"
                        data-fecha="${d.iso}" data-hora="${h}" disabled
                        title="${esc(cita.cliente)} · ${e.txt} · para cambiarlo, cancela la cita"
                        aria-label="${d.dia} ${d.num}, ${h}: cita con ${esc(cita.cliente)}">
                        <span class="celda-cita">${esc(cita.cliente.split(' ')[0])}</span>
                      </button>`;
              return `<button class="semana-celda ${abierta(d.iso, h) ? 'abierto' : 'cerrado'}"
                        data-fecha="${d.iso}" data-hora="${h}" ${pasado ? 'disabled' : ''}
                        title="${abierta(d.iso, h) ? 'Abierto — toca para cerrar' : 'Cerrado — toca para abrir'}"
                        aria-label="${d.dia} ${d.num}, ${h}"></button>`;
            }).join('')}`).join('')}
        </div>
        <p class="admin-nota" style="margin-top:1rem">
          <span class="leyenda-punto abierto"></span> Abierto para citas ·
          <span class="leyenda-punto cerrado"></span> Cerrado ·
          <span class="leyenda-punto con-cita"></span> Ya tienes cita ·
          los días que ya pasaron no se pueden cambiar
        </p>
        <div id="paAgendaAviso"></div>
      </section>

      <section class="admin-card">
        <h2>Bloquear un día completo</h2>
        <p class="admin-vacio" style="text-align:left">
          Vacaciones, capacitación o cualquier día que no puedas atender. Cierra
          todos los horarios de ese día de una vez.
        </p>
        <div class="acciones">
          <input class="form-input" type="date" id="paBloqueo" min="${hoy}" style="max-width:200px" />
          <button class="btn btn-acento btn-sm" id="paBloquear">
            <i class="fas fa-ban"></i> Bloquear
          </button>
        </div>
      </section>`;
  },

  contenido() {
    return `
      <h1 class="admin-page-title">Mi contenido</h1>
      <p class="admin-page-sub">Lo que ve el cliente y lo que se usa en redes</p>
      <div class="tabs-bar">
        <button class="tab-btn activo" data-tab="perfilFotos"><i class="fas fa-user"></i> Perfil</button>
        <button class="tab-btn" data-tab="redes"><i class="fas fa-share-nodes"></i> Redes</button>
      </div>
      <div class="tab-panel activo" id="tab-perfilFotos">
        <p class="admin-nota"><i class="fas fa-triangle-exclamation"></i>
          <b>Estas fotos son provisionales, de un banco de imágenes, y son las
          mismas para todo el equipo.</b> Salen en tu perfil público mientras no
          haya fotos tuyas. La subida todavía no está lista; en cuanto lo esté,
          las tuyas las reemplazan.</p>
        <div class="contenido-grid">
          <img src="${esc(YO_AGENTE.foto)}" alt="" />
          ${FOTOS_APOYO.map((u) => `<img src="${esc(u)}" alt="" />`).join('')}
          <button class="subir-foto" onclick="showToast('La subida de fotos todavía no está lista. Por ahora pídele a tu director que las cargue.')">
            <i class="fas fa-plus"></i><span>Subir</span>
          </button>
        </div>
      </div>
      <div class="tab-panel" id="tab-redes">
        <p class="admin-nota">
          Material casual para que se publique en los canales del equipo.
          No sale en tu perfil.
        </p>
        <div class="contenido-grid">
          <button class="subir-foto" onclick="showToast('La subida de fotos todavía no está lista. Por ahora pídele a tu director que las cargue.')">
            <i class="fas fa-plus"></i><span>Subir</span>
          </button>
        </div>
        <p class="admin-vacio">Todavía no subes material para redes.</p>
      </div>`;
  },

  perfil() {
    const ramos = Object.entries(RAMOS).map(([k, v]) => {
      const tiene = (YO_AGENTE.ramos || []).includes(k);
      const esp = (YO_AGENTE.especialidades || []).includes(k);
      return `<label class="check-ramo ${tiene ? 'activo' : ''}">
        <input type="checkbox" data-ramo="${k}" ${tiene ? 'checked' : ''} />
        <i class="fas ${v.icono}"></i> ${esc(v.label)}
        ${esp ? '<span class="pill pill-acento pill-sm">Especialidad</span>' : ''}
      </label>`;
    }).join('');

    const modos = Object.entries(MODALIDADES).map(([k, v]) => {
      const tiene = (YO_AGENTE.modalidades || []).includes(k);
      return `<label class="check-ramo ${tiene ? 'activo' : ''}">
        <input type="checkbox" data-modalidad="${k}" ${tiene ? 'checked' : ''} />
        <i class="fas ${v.icono}"></i> ${esc(v.label)}
      </label>`;
    }).join('');

    return `
      <h1 class="admin-page-title">Editar perfil</h1>
      <p class="admin-page-sub">Así te ve un cliente que te busca</p>

      <section class="admin-card">
        <h2>Datos que no puedes cambiar</h2>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Nombre <i class="fas fa-lock"></i></label>
            <input class="form-input" value="${esc(YO_AGENTE.nombre)}" readonly />
          </div>
          <div class="form-group">
            <label class="form-label">Cédula CNSF <i class="fas fa-lock"></i></label>
            <input class="form-input" value="${esc(YO_AGENTE.cedula || '')}" readonly />
          </div>
        </div>
        <p class="admin-nota">
          Tu nombre y tu cédula los administra tu director. Si hay un error, avísale.
        </p>
      </section>

      <section class="admin-card">
        <h2>Tu presentación</h2>
        <div class="form-group">
          <label class="form-label" for="pfTitulo">Titular</label>
          <input class="form-input" id="pfTitulo" value="${esc(YO_AGENTE.titulo || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="pfDesc">Sobre ti</label>
          <textarea class="form-input" id="pfDesc" rows="4">${esc(YO_AGENTE.descripcion || '')}</textarea>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="pfZona">Zona</label>
            <input class="form-input" id="pfZona" value="${esc(YO_AGENTE.zona || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pfWa">WhatsApp</label>
            <input class="form-input" id="pfWa" value="+${esc(YO_AGENTE.whatsapp || '')}" />
          </div>
        </div>
      </section>

      <section class="admin-card">
        <h2>Seguros que manejas</h2>
        <div class="check-grid">${ramos}</div>
      </section>

      <section class="admin-card">
        <h2>Cómo puedes atender</h2>
        <div class="check-grid">${modos}</div>
      </section>

      <button class="btn btn-acento btn-lg" id="paGuardarPerfil">
        <i class="fas fa-floppy-disk"></i> Guardar cambios
      </button>
      <div id="paPerfilAviso"></div>`;
  },

  // El agente ve solo lo suyo: el RLS ya filtra las dos vistas, así que la
  // misma plantilla sirve sin la columna de agente, que aquí sobra.
  cartera()   { return seccionCartera(false); },
  clientes()  { return seccionClientes(); },
  actividad() { return seccionActividad(); },

  config() {
    return `
      <h1 class="admin-page-title">Configuración</h1>
      <section class="admin-card">
        <h2>Tu acceso</h2>
        <div class="form-group">
          <label class="form-label">Correo de acceso <i class="fas fa-lock"></i></label>
          <input class="form-input" value="${esc(CORREO_ACCESO || YO_AGENTE.email || 'tu@correo.mx')}" readonly />
        </div>
        <p class="admin-nota">
          Tu correo de acceso lo administra tu director, igual que tu nombre y
          tu cédula. Si hay un error, avísale.
        </p>
        <div class="cfg-dato">
          <div>
            <span class="form-label">Contraseña</span>
            <b>••••••••</b>
          </div>
          <button class="btn btn-ghost btn-sm" onclick="abrirCambioPassword()">
            <i class="fas fa-key"></i> Cambiar
          </button>
        </div>
        <p class="admin-nota">
          La contraseña sí es tuya y solo tuya: cámbiala cuando quieras y no se
          la des a nadie, tampoco a tu director. Si se te olvida, en la pantalla
          de acceso está «¿Olvidaste tu contraseña?».
        </p>
      </section>
      <section class="admin-card">
        <h2>Reseñas de clientes</h2>
        <p class="admin-vacio" style="text-align:left">
          Puedes dejar una nota privada sobre un cliente para avisarle al resto
          del equipo. Solo la ven tus compañeros y el director; el cliente nunca.
        </p>
        <button class="btn btn-outline btn-sm" onclick="abrirResenaCliente()">
          <i class="fas fa-user-pen"></i> Calificar a un cliente
        </button>
      </section>`;
  },
};

/* Si esa cita ya produjo un cliente, ofrecer registrarlo otra vez crearía un
   duplicado. Devuelve false mientras los clientes no estén cargados: es mejor
   ofrecer el botón y que el selector filtre, que esconderlo por no saber. */
function citaYaEsCliente(citaId) {
  if (!CLIENTES.cargado) return false;
  return CLIENTES.filas.some((c) => c.cita_origen_id === citaId);
}

function filaCitaAgente(c) {
  const e = ETIQUETA_ESTADO[c.estado] || { txt: c.estado, clase: '' };
  const m = MODALIDADES[c.modalidad] || { label: c.modalidad, icono: 'fa-circle' };
  return `
    <li class="cita-item">
      <div class="cita-fecha">
        <span class="cita-dia">${fechaCorta(c.fecha)}</span>
        <span class="cita-hora">${esc(c.hora)}</span>
      </div>
      <div class="cita-cuerpo">
        <strong>${esc(c.cliente)}</strong>
        <span class="table-sub">
          <i class="fas ${m.icono}"></i> ${esc(m.label)} · ${esc((RAMOS[c.ramo] || {}).label || c.ramo)}
        </span>
        ${c.mensaje ? `<span class="cita-msg">“${esc(c.mensaje)}”</span>` : ''}
        ${c.contexto ? `<div class="cita-contexto">
          <b><i class="fas fa-comments"></i> Lo que contó antes de agendar${
            c.urgencia === 'pronto' ? ' · corre prisa' : ''}</b>
          ${esc(c.contexto)}
        </div>` : ''}
        <div class="acciones" style="margin-top:.5rem">
          ${c.estado === 'pendiente' ? `
            <button class="btn btn-acento btn-sm" data-cita-id="${esc(c.id)}" data-cita-estado="confirmada">
              <i class="fas fa-check"></i> Confirmar</button>
            <button class="btn btn-ghost btn-sm" data-cita-id="${esc(c.id)}" data-cita-estado="cancelada">
              <i class="fas fa-xmark"></i> Cancelar</button>` : ''}
          ${c.estado === 'confirmada' ? `
            <button class="btn btn-acento btn-sm" data-cita-id="${esc(c.id)}" data-cita-estado="completada">
              <i class="fas fa-circle-check"></i> Ya la atendí</button>
            <button class="btn btn-ghost btn-sm" data-cita-id="${esc(c.id)}" data-cita-estado="no_asistio">
              <i class="fas fa-user-slash"></i> No llegó</button>` : ''}
          <a class="btn btn-wa btn-sm" href="${esc(waLink(c.wa, `Hola ${c.cliente}, te escribo por tu cita.`))}"
             target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i> Escribir</a>
          ${c.estado === 'completada' ? (citaYaEsCliente(c.id)
            ? '<span class="pill pill-ok pill-sm"><i class="fas fa-user-check"></i> Ya es tu cliente</span>'
            : `<button class="btn btn-ghost btn-sm" onclick="abrirNuevoCliente('${esc(c.id)}')">
                 <i class="fas fa-user-plus"></i> Registrar como cliente
               </button>`) : ''}
          <button class="btn btn-ghost btn-sm" onclick="abrirResenaCliente('${esc(c.cliente)}', '${esc(c.wa || '')}')">
            <i class="fas fa-user-pen"></i> Nota del cliente
          </button>
        </div>
      </div>
      <div class="cita-lado"><span class="pill ${e.clase}">${esc(e.txt)}</span></div>
    </li>`;
}

function activarTabsCitas() {
  $$('.tabs-bar .tab-btn').forEach((b) => b.addEventListener('click', () => {
    $$('.tabs-bar .tab-btn').forEach((x) => x.classList.toggle('activo', x === b));
    $$('.tab-panel').forEach((p) => p.classList.toggle('activo', p.id === 'tab-' + b.dataset.tab));
  }));
}

/* Reseña de cliente — privada entre el equipo y el Director (tabla
   `resenas_clientes`). Nunca se muestra en el sitio público. */
function abrirResenaCliente(cliente, wa) {
  const tipos = [
    { k: 'bueno',   label: 'Buen cliente', icono: 'fa-face-smile',
      tags: ['Puntual', 'Claro con lo que quiere', 'Contrató', 'Recomendaría'] },
    { k: 'neutral', label: 'Neutral', icono: 'fa-face-meh',
      tags: ['Solo cotizaba', 'Pidió tiempo', 'Comparando opciones'] },
    { k: 'cuidado', label: 'Cuidado', icono: 'fa-triangle-exclamation',
      tags: ['No llegó', 'Datos falsos', 'Ya lo atendió otro del equipo', 'Trato difícil'] },
  ];

  $('#clienteBody').innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">Nota sobre el cliente</h3>
      <button class="modal-close" onclick="closeModal('clienteModal')"><i class="fas fa-times"></i></button>
    </div>
    <p class="modal-sub">
      La ven tus compañeros y tu director, para saber a qué atenerse.
      El cliente nunca la ve.
    </p>
    <div class="imp-mapeo">
      <div class="form-group">
        <label class="form-label" for="rcCliente">Cliente</label>
        <input class="form-input" id="rcCliente" value="${esc(cliente || '')}" placeholder="Nombre" />
      </div>
      <div class="form-group">
        <label class="form-label" for="rcWa">WhatsApp *</label>
        <input class="form-input" id="rcWa" value="${esc(wa || '')}" placeholder="+52..." />
        <p class="modal-texto imp-nota">Es con lo que el equipo lo reconoce si
          vuelve a aparecer; el nombre se escribe de muchas formas.</p>
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">¿Cómo te fue?</label>
      <div class="rc-tipos">
        ${tipos.map((t, i) => `
          <button type="button" class="rc-tipo ${i === 0 ? 'activo' : ''}" data-tipo="${t.k}">
            <i class="fas ${t.icono}"></i><span>${t.label}</span>
          </button>`).join('')}
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Etiquetas</label>
      <div class="rc-tags" id="rcTags"></div>
    </div>
    <div class="form-group">
      <label class="form-label" for="rcNota">Nota (opcional)</label>
      <textarea class="form-input" id="rcNota" rows="2" placeholder="Algo que le sirva al equipo…"></textarea>
    </div>
    <button class="btn btn-acento w-full" id="rcGuardar">
      <i class="fas fa-floppy-disk"></i> Guardar nota
    </button>
    <div id="rcAviso"></div>`;

  const pintarTags = (k) => {
    const t = tipos.find((x) => x.k === k);
    $('#rcTags').innerHTML = t.tags
      .map((x) => `<button type="button" class="rc-tag">${esc(x)}</button>`).join('');
    $$('.rc-tag').forEach((b) => b.addEventListener('click', () => b.classList.toggle('activo')));
  };

  $$('.rc-tipo').forEach((b) => b.addEventListener('click', () => {
    $$('.rc-tipo').forEach((x) => x.classList.toggle('activo', x === b));
    pintarTags(b.dataset.tipo);
  }));

  pintarTags('bueno');
  $('#rcGuardar').addEventListener('click', guardarResenaCliente);
  openModal('clienteModal');
}

async function guardarResenaCliente() {
  const aviso = $('#rcAviso');
  const wa = $('#rcWa').value.replace(/[^\d+]/g, '');
  const nombre = $('#rcCliente').value.trim();
  const tipo = ($('.rc-tipo.activo') || {}).dataset ? $('.rc-tipo.activo').dataset.tipo : 'bueno';
  const tags = $$('.rc-tag.activo').map((b) => b.textContent.trim());

  if (!wa) { aviso.innerHTML = '<p class="imp-error">Falta el WhatsApp: es la llave con la que el equipo lo reconoce.</p>'; return; }
  if (!window.sbClient || !DATOS_REALES_AGENTE || !YO_AGENTE || !YO_AGENTE.id) {
    aviso.innerHTML = '<p class="imp-error">En modo demostración no se guarda.</p>'; return;
  }

  const btn = $('#rcGuardar');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…';
  try {
    // La tabla no tiene columna de nombre —se cruza por WhatsApp— así que el
    // nombre se antepone a la nota para que el equipo sepa de quién habla.
    const notas = [nombre, $('#rcNota').value.trim()].filter(Boolean).join(' — ');
    const { error } = await sbClient.from('resenas_clientes').insert({
      agente_id: YO_AGENTE.id, cliente_whatsapp: wa, tipo, tags, notas: notas || null,
    });
    if (error) throw error;
    closeModal('clienteModal');
    showToast('Nota guardada. La ve tu equipo y tu director.');
  } catch (e) {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-floppy-disk"></i> Guardar nota';
    aviso.innerHTML = `<p class="imp-error">No se pudo guardar: ${esc(e.message || 'error')}</p>`;
  }
}

/* ===========================================================================
   16. Aviso de demostración
   ---------------------------------------------------------------------------
   El sitio publicado muestra agentes inventados, con cédulas inventadas, sobre
   fotos de banco de imágenes. Sin este aviso alguien puede creer que son
   personas reales a las que puede contratar un seguro.

   Va atado a DEMO: en cuanto se conecte una base real desaparece solo.
   =========================================================================== */
function inyectarAvisoDemo() {
  if (!DEMO) return;
  if (document.body.classList.contains('panel-page')) return;  // los paneles ya traen el suyo
  if ($('#avisoDemo')) return;

  document.body.insertAdjacentHTML('afterbegin', `
    <div class="aviso-demo" id="avisoDemo">
      <i class="fas fa-flask"></i>
      <span><b>Demostración.</b> Los agentes, las cédulas, las reseñas y las
      fotos son ficticios. No es un servicio real y no hay nadie a quien contratar.</span>
    </div>`);
  document.body.classList.add('con-aviso-demo');
}

/* ===========================================================================
   17. Ramos y zonas (ramos.html)
   =========================================================================== */

/* Qué cubre cada ramo, en palabras de alguien que no vende seguros. */
const RAMOS_DESC = {
  auto:           'Tu carro contra choque, robo y daños a terceros. El más común y el que casi todos ya traen.',
  vida:           'Si te pasa algo, tu familia recibe una suma. Algunos además juntan ahorro con los años.',
  gastos_medicos: 'Hospital, cirugías y tratamientos caros. Cubre lo que el seguro social no alcanza.',
  hogar:          'Tu casa y lo que hay dentro: incendio, sismo, robo y daños a los vecinos.',
  empresarial:    'Tu negocio: inventario, equipo, responsabilidad civil y las unidades de reparto.',
  educativo:      'Un plan que junta dinero para la universidad de tus hijos, pase lo que pase.',
  fianzas:        'Garantiza ante un tercero que vas a cumplir un contrato. Obligatorio en obra pública.',
  ahorro:         'Guardas una cantidad cada mes y crece con los años, con la aseguradora respondiendo por el capital.',
  retiro:         'Para cuando dejes de trabajar. Tiene ventajas fiscales que una cuenta de ahorro normal no da.',
  mascotas:       'Veterinario, cirugías y accidentes de tu perro o gato. Lo que una urgencia te sacaría del bolsillo de golpe.',
};

function initRamos() {
  const grid = $('#ramosGrid');
  if (!grid) return;

  // Cuántos agentes manejan cada ramo — el conteo sale de los datos, no fijo.
  const cuenta = (r) => AGENTES.filter((a) => (a.ramos || []).includes(r)).length;

  const ordenados = Object.entries(RAMOS).sort((a, b) => cuenta(b[0]) - cuenta(a[0]));

  grid.innerHTML = ordenados.map(([k, v], i) => `
    <a class="ramo-card ${i === 0 ? 'doble' : ''}" href="agentes.html?ramo=${k}"
       style="--ramo-color:${v.color}">
      <div class="ramo-card-fondo"></div>
      <i class="fas ${v.icono} ramo-card-icono"></i>
      <div class="ramo-card-info">
        <h3>${esc(v.label)}</h3>
        <p>${esc(RAMOS_DESC[k] || '')}</p>
        <span class="ramo-card-count">
          ${cuenta(k)} ${cuenta(k) === 1 ? 'agente lo maneja' : 'agentes lo manejan'}
          <i class="fas fa-arrow-right"></i>
        </span>
      </div>
    </a>`).join('');

  // Zonas: se marca cuántos agentes hay en cada una para no prometer de más.
  const zonas = CONFIG.ZONAS.slice(1);
  $('#zonasGrid').innerHTML = zonas.map((z) => {
    const n = AGENTES.filter((a) => a.zona === z).length;
    return `
      <a class="zona-card ${n ? '' : 'vacia'}" href="agentes.html?zona=${encodeURIComponent(z)}">
        <i class="fas fa-location-dot"></i>
        <div>
          <strong>${esc(z)}</strong>
          <span>${n ? `${n} ${n === 1 ? 'agente' : 'agentes'}` : 'Sin agentes por ahora'}</span>
        </div>
        <i class="fas fa-chevron-right zona-flecha"></i>
      </a>`;
  }).join('');

  // Tags: lo que la gente busca, no nombres técnicos de producto.
  const tags = [
    { txt: 'Seguro de auto barato',        ramo: 'auto' },
    { txt: 'Gastos médicos para la familia', ramo: 'gastos_medicos' },
    { txt: 'Ahorro para la universidad',   ramo: 'educativo' },
    { txt: 'Flotilla de la empresa',       ramo: 'empresarial' },
    { txt: 'Seguro de vida con ahorro',    ramo: 'vida' },
    { txt: 'Fianza de cumplimiento',       ramo: 'fianzas' },
    { txt: 'Casa contra sismo',            ramo: 'hogar' },
    { txt: 'Plan personal de retiro',      ramo: 'retiro' },
    { txt: 'Ahorro que dé rendimiento',    ramo: 'ahorro' },
    { txt: 'Seguro para mi perro',         ramo: 'mascotas' },
    { txt: 'Cambiar de aseguradora',       ramo: '' },
    { txt: 'Revisar mi póliza actual',     ramo: '' },
  ];
  $('#tagsGrid').innerHTML = tags.map((t) =>
    `<a class="tag" href="agentes.html${t.ramo ? '?ramo=' + t.ramo : ''}">${esc(t.txt)}</a>`).join('');
}

/* ===========================================================================
   18. Postulación de agentes (unete.html)
   =========================================================================== */
function initPostular() {
  const form = $('#formPostular');
  if (!form) return;

  $('#pRamos').innerHTML = Object.entries(RAMOS).map(([k, v]) => `
    <label class="check-ramo">
      <input type="checkbox" value="${k}" />
      <i class="fas ${v.icono}"></i> ${esc(v.label)}
    </label>`).join('');

  $$('#pRamos .check-ramo').forEach((l) => {
    const box = l.querySelector('input');
    box.addEventListener('change', () => l.classList.toggle('activo', box.checked));
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('#pSubmit');
    const err = $('#pError');
    const fallar = (m) => { err.style.display = 'block'; err.querySelector('span').textContent = m; };

    err.style.display = 'none';
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Enviando…';

    const restaurar = () => {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-paper-plane"></i> Enviar postulación';
    };

    const postulacion = {
      nombre: $('#pNombre').value.trim(),
      whatsapp: $('#pWa').value.trim(),
      ciudad: $('#pCiudad').value.trim() || null,
      cedula: $('#pCedula').value.trim() || null,
      experiencia: $('#pExp').value,
      ramos: $$('#pRamos input:checked').map((b) => b.value),
      mensaje: $('#pMsg').value.trim() || null,
      estado: 'nueva',
    };

    if (DEMO) {
      // Sin base no se guarda nada. Decirlo, no simular que sí.
      setTimeout(() => {
        form.classList.add('oculto');
        $('#pExito').classList.remove('oculto');
        $('#pExito').insertAdjacentHTML('beforeend',
          '<p class="pf-legal">Esto es una demostración: la postulación no se guardó.</p>');
        restaurar();
      }, 700);
      return;
    }

    try {
      const { error } = await sbClient.from('postulaciones').insert(postulacion);
      if (error) throw error;
      form.classList.add('oculto');
      $('#pExito').classList.remove('oculto');
    } catch (e) {
      console.error(e);
      fallar('No se pudo enviar. Intenta de nuevo o escríbenos por WhatsApp.');
      restaurar();
    }
  });
}

/* ===========================================================================
   19. Cartera — el CRM de pólizas, como sección de los dos paneles

   Antes vivía en `cartera/`, una mini-app aparte con su propio CSS, sus
   propios módulos y su propio login. Se veía y se sentía como otra
   aplicación: fuente del sistema en vez de Poppins, sin Font Awesome, y un
   salto de página al entrar. Aquí se renderiza como una sección más, con los
   mismos componentes que Ingresos o Afiliación.

   Las dos vistas hacen el filtrado por RLS, no por parámetro: el agente ve lo
   suyo y el Director lo de su equipo, sin que el cliente tenga que pedirlo.
   =========================================================================== */

// `pagados`: claves «póliza|fecha» de los recibos marcados como pagados
// (db/15_recibos.sql), y `pagadosEn`, cuándo se marcó cada uno: el reporte de
// la aseguradora no deshace una marca hecha después de descargarlo.
// `recibosOk` dice si esa tabla existe: sin ella, Cobranza enseña los recibos
// pero no deja marcarlos.
// `datos`: con la misma clave, lo que dijo el reporte de la aseguradora de
// cada recibo —monto, folio, estatus— (db/16_recibos_reporte.sql). `datosOk`
// dice si esa tabla existe: sin ella, el reporte no guarda montos.
const CARTERA = { polizas: [], oportunidades: [], cargado: false, error: '',
                  pagados: new Set(), pagadosEn: new Map(), recibosOk: false,
                  datos: new Map(), datosOk: false };

const OPORTUNIDAD_ETIQUETA = {
  cross_sell:           { txt: 'Venta cruzada',      clase: 'pill-ok'   },
  riesgo_no_renovacion: { txt: 'Riesgo de fuga',     clase: 'pill-err'  },
  revision_cobertura:   { txt: 'Revisar cobertura',  clase: 'pill-warn' },
};

const ESTATUS_POLIZA = {
  activa:      { txt: 'Activa',      clase: 'pill-ok'   },
  por_vencer:  { txt: 'Por vencer',  clase: 'pill-warn' },
  renovada:    { txt: 'Renovada',    clase: 'pill-ok'   },
  cancelada:   { txt: 'Cancelada',   clase: 'pill-off'  },
  no_renovada: { txt: 'No renovada', clase: 'pill-err'  },
};

const money = (n) => '$' + Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits: 0 });
const diasPara = (fecha) =>
  Math.round((new Date(fecha + 'T00:00:00') - new Date().setHours(0, 0, 0, 0)) / 86400000);

/* ── Recordatorio de renovación por WhatsApp (23-dic-2026) ───────────────────
   El botón «Recordar» abre el WhatsApp de quien lo pulsa con el mensaje ya
   escrito y firmado por él: le llega al cliente desde su número y con su
   nombre. Lo aprueba al pulsar enviar, y antes puede corregir lo que quiera.
   No pasa por ninguna API ni cuesta nada.

   En el panel del Director firma el Director y remite al agente, que es quien
   lleva la relación con el cliente. Y solo en el del agente queda anotado en
   `actividad` (ver `anotarRecordatorio`). */

// «12 de enero». Por componentes, no con toISOString: ver hoyISO().
const fechaLarga = (f) => {
  const [y, m, d] = String(f).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-MX', { day: 'numeric', month: 'long' });
};

// «venció el 3 de enero» · «vence hoy» · «vence mañana, 4 de enero» · «vence el 9 de enero»
function cuandoVence(f) {
  const d = diasPara(f);
  const fecha = fechaLarga(f);
  return d < 0 ? `venció el ${fecha}`
    : d === 0 ? 'vence hoy'
    : d === 1 ? `vence mañana, ${fecha}`
    : `vence el ${fecha}`;
}

/* Lo que comparten los mensajes al cliente —renovación y cobro—: quién firma,
   cómo se nombra la póliza y si se le remite al agente. Remite en el panel
   del Director, cuando la póliza es de otro: el que lleva al cliente es el
   agente. */
function partesMensaje(p) {
  const ramo = RAMOS[p.ramo] || {};
  const enAgente = !!$('#paMain');
  const firma = (enAgente && YO_AGENTE && YO_AGENTE.nombre) || (MI_USUARIO && MI_USUARIO.nombre) || '';
  const marca = [CONFIG.MARCA, CONFIG.SUBMARCA].filter(Boolean).join(' ');
  return {
    saludo: `Hola ${p.cliente_nombre}, ${firma ? `soy ${firma}, ` : ''}de ${marca}. `,
    que: ramo.frase || `tu seguro de ${String(ramo.label || p.ramo || '').toLowerCase()}`,
    poliza: p.numero_poliza ? ` (póliza ${p.numero_poliza})` : '',
    remite: !enAgente && p.agente_nombre && p.agente_id !== MI_USUARIO_ID,
  };
}

function mensajeRenovacion(p) {
  const d = diasPara(p.fecha_vencimiento);
  const { saludo, que, poliza, remite } = partesMensaje(p);
  const cierre = remite
    ? `${p.agente_nombre}, quien lleva tu póliza, te puede ayudar con la renovación. ¿Te parece si te contacta?`
    : d < 0 ? 'Me gustaría ayudarte con la renovación cuanto antes. ¿Cuándo te queda bien que lo veamos?'
    : '¿Te parece si revisamos la renovación para que no te quedes sin cobertura?';
  return `${saludo}Te escribo porque ${que}${poliza} ${cuandoVence(p.fecha_vencimiento)}. ${cierre}`;
}

/* El de un recibo. Si ya venció no promete una fecha límite: el plazo para
   pagarlo depende del producto (ver DIAS_GRACIA) y el agente no lo tiene a la
   mano. Pregunta, porque el «pagado» de aquí es el que se marcó a mano y el
   cliente pudo haber pagado sin que nadie lo anotara.
   El monto va solo si lo dio el reporte de la aseguradora: no se calcula de
   la prima anual, porque el pago fraccionado lleva recargo y el cliente
   pagaría una cifra distinta de la del mensaje. */
function mensajeCobro(r) {
  const p = r.poliza;
  const { saludo, que, poliza, remite } = partesMensaje(p);
  const d = datosRecibo(r);
  const monto = d && d.monto !== null ? ` por ${montoRecibo(d.monto, d.moneda)}` : '';
  const cierre = remite
    ? `${p.agente_nombre}, quien lleva tu póliza, te puede ayudar con el pago. ¿Te parece si te contacta?`
    : diasPara(r.fecha) < 0
      ? '¿Me confirmas si ya quedó pagado? Si no, te ayudo con el pago para que tu póliza no se cancele.'
      : 'Si ya lo pagaste, ignora este mensaje; si necesitas ayuda con el pago, aquí estoy.';
  return `${saludo}Te escribo porque el recibo de ${que}${poliza}${monto} ${cuandoVence(r.fecha)}. ${cierre}`;
}

const textoUltimoContacto = (f) => {
  if (!f) return 'Sin contacto registrado';
  const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(f).setHours(0, 0, 0, 0)) / 86400000);
  return 'Último contacto: ' + (d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`);
};

/* La fecha del último contacto va con el cliente (`v_polizas_detalle` la saca
   de `actividad` por cliente), por eso se marca con su id: al anotar un
   recordatorio se actualizan todas sus filas a la vez. */
const lineaUltimoContacto = (p) =>
  `<span class="tabla-sub" data-ultimo-cliente="${esc(p.cliente_id)}">${textoUltimoContacto(p.ultimo_contacto)}</span>`;

/* Va debajo del nombre del cliente y no en una columna al final: en el
   celular las tablas del panel se deslizan de lado y la última columna queda
   fuera de la pantalla. La primera siempre se ve. */
function botonRecordar(p) {
  const href = waLink(p.cliente_telefono, mensajeRenovacion(p));
  const boton = href
    ? `<a class="btn btn-wa btn-sm btn-recordar" target="_blank" rel="noopener"
          href="${esc(href)}" data-recordar="${esc(p.id)}"
          title="Abre WhatsApp con el recordatorio ya escrito. Lo revisas y lo envías tú."
          aria-label="Recordarle a ${esc(p.cliente_nombre)} su renovación por WhatsApp">
         <i class="fab fa-whatsapp"></i> Recordar</a>`
    : '<span class="tabla-sub">Sin teléfono</span>';
  return `<div class="recordar">${boton}${lineaUltimoContacto(p)}</div>`;
}

/* Solo en el panel del agente, y delegado en el documento: la tabla se
   repinta al cambiar de pestaña o al importar, y así no hay que volver a
   engancharla. El Director NO escribe en `actividad` —el RLS no lo deja, a
   propósito: el registro de contacto es del agente que lo hizo—, así que en
   su panel el botón solo abre WhatsApp.

   Se anota al pulsar, no al enviar: WhatsApp no le avisa a la página si el
   mensaje salió. Por eso el aviso dice que quedó anotado, para que el agente
   sepa qué pasó. */
const RECORDADOS = new Set();   // un doble toque no deja dos contactos

async function anotarRecordatorio(ev) {
  const a = ev.target.closest && ev.target.closest('a[data-recordar]');
  if (!a || !$('#paMain')) return;
  const p = CARTERA.polizas.find((x) => String(x.id) === a.dataset.recordar);
  if (!p) return;
  // El de un recibo lleva `data-recibo` con su fecha. Se cuenta aparte de la
  // renovación de la misma póliza, y cada recibo aparte de los otros.
  const recibo = a.dataset.recibo || '';
  const clave = recibo ? claveRecibo(p.id, recibo) : p.id;
  if (RECORDADOS.has(clave)) return;
  if (!window.sbClient || !MI_USUARIO_ID) {
    showToast('Se abrió WhatsApp, pero sin sesión no se pudo anotar en tu historial.', 'error');
    return;
  }
  RECORDADOS.add(clave);
  const fecha = recibo || p.fecha_vencimiento;
  const d = diasPara(fecha);
  try {
    const { error } = await sbClient.from('actividad').insert({
      agente_id: MI_USUARIO_ID,
      cliente_id: p.cliente_id,
      poliza_id: p.id,
      tipo: 'whatsapp',
      resultado: 'pendiente',
      descripcion: `Recordatorio de ${recibo ? 'pago' : 'renovación'} por WhatsApp: `
        + `${(RAMOS[p.ramo] || {}).label || p.ramo}`
        + `${p.numero_poliza ? `, póliza ${p.numero_poliza}` : ''}, `
        + `${recibo ? 'recibo que ' : ''}${d < 0 ? 'venció' : 'vence'} el ${fechaCorta(fecha)}.`,
    });
    if (error) throw error;
    const ahora = new Date().toISOString();
    CARTERA.polizas.forEach((x) => { if (x.cliente_id === p.cliente_id) x.ultimo_contacto = ahora; });
    $$(`[data-ultimo-cliente="${CSS.escape(String(p.cliente_id))}"]`)
      .forEach((el) => { el.textContent = textoUltimoContacto(ahora); });
    ACTIVIDAD.cargado = false;   // que «Actividad» lo enseñe al entrar
    showToast(`Anotado en el historial de ${p.cliente_nombre}.`, 'success');
  } catch (e) {
    RECORDADOS.delete(clave);
    showToast('Se abrió WhatsApp, pero no se pudo anotar en tu historial: ' + (e.message || 'error'), 'error');
  }
}
document.addEventListener('click', anotarRecordatorio);

/* ── Pólizas por vencer en «Mi día» (23-dic-2026) ────────────────────────────
   El resumen de la mañana del agente: lo vencido sin renovar y lo que vence
   en los próximos 7 días, cada póliza con su «Recordar». La lista completa
   (60 días) sigue en Cartera → «Por vencer»; aquí solo lo urgente, para que
   se lea de un vistazo.

   Lo vencido va sin límite hacia atrás, como en el desglose del Director:
   una póliza vencida y sin renovar sigue siendo trabajo pendiente.

   «Mi día» es lo primero que se abre y la cartera se pedía hasta entrar a
   «Mi cartera». Ahora la pide «Mi día» (ver `ir` en initPanelAgente) y,
   cuando llega, solo se repintan este bloque y el indicador «Pólizas del
   mes», para no mover lo demás de la pantalla. */
const DIAS_VENCEN_HOY = 7;

function itemVence(p) {
  const d = diasPara(p.fecha_vencimiento);
  return `<li class="cita-item vence-item">
    <div class="cita-fecha${d < 0 ? ' vencida' : ''}">
      <span class="cita-dia">${fechaCorta(p.fecha_vencimiento)}</span>
      <span class="cita-hora">${d < 0 ? 'vencida' : d === 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} d`}</span>
    </div>
    <div class="cita-cuerpo">
      <strong>${esc(p.cliente_nombre)}</strong>
      <span class="table-sub">${esc((RAMOS[p.ramo] || {}).label || p.ramo)} ·
        <span class="vence-poliza">póliza ${esc(p.numero_poliza)}</span> · ${money(p.prima_anual)}</span>
      ${botonRecordar(p)}
    </div>
  </li>`;
}

function bloqueVencenHoy() {
  if (!CARTERA.cargado) return '<p class="admin-vacio"><i class="fas fa-spinner fa-spin"></i> Revisando tu cartera…</p>';
  if (CARTERA.error) return `<p class="admin-vacio">No se pudo leer tu cartera: ${esc(CARTERA.error)}</p>`;
  if (!CARTERA.polizas.length) {
    return `<p class="admin-vacio">Todavía no hay pólizas en tu cartera. Cuando la subas con
        «Importar de Excel», aquí verás cada mañana las que están por vencer.</p>
      <button class="btn btn-ghost btn-sm vencen-mas" type="button" onclick="irASeccion('cartera')">
        <i class="fas fa-folder-open"></i> Ir a Mi cartera</button>`;
  }
  // VIVA (sección 21) es el mismo filtro de vigencia que usan la vista y el
  // desglose del Director: si alguno cambia, cambian juntos.
  const lista = CARTERA.polizas
    .filter((p) => VIVA(p) && diasPara(p.fecha_vencimiento) <= DIAS_VENCEN_HOY)
    .sort((a, b) => String(a.fecha_vencimiento).localeCompare(String(b.fecha_vencimiento)));
  // Mismo criterio que la pestaña «Por vencer» de Cartera, a donde lleva.
  const en60 = CARTERA.polizas.filter((p) => {
    const d = diasPara(p.fecha_vencimiento);
    return VIVA(p) && d >= 0 && d <= 60;
  }).length;
  const mas = en60 ? `<button class="btn btn-ghost btn-sm vencen-mas" type="button"
      onclick="irASeccion('cartera', 'vencen')">Ver todo lo que vence en 60 días (${en60})</button>` : '';
  return (lista.length
    ? `<ul class="lista-citas">${lista.map(itemVence).join('')}</ul>`
    : `<p class="admin-vacio">Nada vence en los próximos ${DIAS_VENCEN_HOY} días.</p>`) + mas;
}

// El mes por componentes locales: con toISOString(), el último día del mes
// a partir de las 18:00 ya contaba el mes siguiente (ver hoyISO()).
function kpiPolizasMes() {
  const listo = CARTERA.cargado && !CARTERA.error;
  const mes = hoyISO().slice(0, 7);
  const n = listo ? CARTERA.polizas.filter((p) => String(p.fecha_inicio || '').slice(0, 7) === mes).length : '—';
  const pie = listo ? 'con fecha de inicio este mes'
    : !window.sbClient ? 'sin conexión a la base'
    : CARTERA.cargado ? 'no se pudo leer tu cartera'
    : 'revisando tu cartera…';
  return kpi('fa-file-contract', 'Pólizas del mes', n, pie);
}

// Cuando llega la cartera: las pólizas por vencer, el indicador y los recibos.
function repintarMiDia() {
  const cuerpo = $('#paVencenCuerpo');
  if (cuerpo) cuerpo.innerHTML = bloqueVencenHoy();
  const k = $('#paKpiPolizas');
  if (k) k.innerHTML = kpiPolizasMes();
  repintarRecibos();
}

/* Un botón dentro del contenido que lleva a otra sección del panel. Los de
   la barra lateral se enganchan una sola vez al arrancar y lo que se pinta
   después no; así que se pulsa el de la barra, que también existe en el
   celular aunque ahí esté oculto. `pestana` abre una pestaña de la sección. */
function irASeccion(sec, pestana) {
  const b = $(`.admin-nav-item[data-sec="${sec}"]`);
  if (!b) return;
  b.click();
  if (pestana) { const t = $(`.tab-btn[data-tab="${pestana}"]`); if (t) t.click(); }
  window.scrollTo(0, 0);
}

/* ── Recibos y cobranza (23-dic-2026) ────────────────────────────────────────
   Una póliza que se paga por mes, trimestre o semestre tiene un recibo por
   periodo, y si uno se queda sin pagar la póliza deja de cubrir. La base no
   guarda los recibos: se calculan aquí con `forma_pago`, contando hacia atrás
   desde `fecha_vencimiento`. Así salen bien aunque `fecha_inicio` sea la de la
   primera contratación y no la de esta vigencia. La anual no tiene más recibo
   que la renovación, que ya está en «Por vencer».

   Lo que se guarda es lo que no se calcula: qué recibo ya se pagó
   (`recibos_pagados`, db/15_recibos.sql), que se marca a mano o con el
   reporte «Pólizas pendientes» de la aseguradora (sección 20), y lo que ese
   reporte dice de cada recibo: monto, folio y estatus (`recibos_reporte`,
   db/16_recibos_reporte.sql). Las pólizas con cargo automático no salen: se
   cobran solas, y marcarlas es un clic por póliza, no uno al mes.

   Un recibo vencido sigue a la vista DIAS_GRACIA días. Si el contrato no fija
   otro plazo, la ley da 30 días naturales para pagarlo (art. 40 de la Ley
   sobre el Contrato de Seguro); pasado el plazo sin pago, la póliza deja de
   cubrir y ya no hay recibo que cobrar. El plazo lo fija cada producto y
   puede ser menor: por eso el mensaje al cliente no promete fecha. */
const MESES_RECIBO = { mensual: 1, trimestral: 3, semestral: 6 };
const DIAS_GRACIA = 30;
const DIAS_COBRANZA = 30;    // hacia adelante, en la pestaña Cobranza
// Lo marcado en esta visita sigue a la vista, con «Deshacer», hasta recargar.
const PAGADOS_AQUI = new Set();
const AUTOMATICOS_AQUI = new Set();

const claveRecibo = (polizaId, fecha) => `${polizaId}|${fecha}`;

// Lo que dijo el reporte de la aseguradora de este recibo, si lo hay.
const datosRecibo = (r) => CARTERA.datos.get(claveRecibo(r.poliza.id, r.fecha)) || null;

/* El monto de un recibo, con centavos: es lo que el cliente va a pagar, y
   «$1,542» no es «$1,541.67» (el `money()` de las primas redondea). La
   moneda la dice el reporte (`monedaDe`). Se lee igual en la lista y dentro
   del mensaje: «por $1,541.67», «por 820.50 dólares». */
function montoRecibo(n, moneda) {
  const cifra = Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return moneda === 'USD' ? `${cifra} dólares` : moneda === 'UDI' ? `${cifra} UDIS` : '$' + cifra;
}

// El estatus del reporte que vale la pena enseñar junto al recibo. «Pendiente»
// no: es lo que dice la lista entera.
const ESTATUS_RECIBO_REPORTE = {
  rechazado: { txt: 'Cargo rechazado', clase: 'pill-err' },
  cancelado: { txt: 'Cancelado por la aseguradora', clase: 'pill-off' },
};

/* Monto · folio, y el estatus si dice algo, debajo de la póliza. Solo lo que
   trajo el reporte: un recibo sin él se queda como estaba. La fecha del
   reporte va en el `title`, para quien pase el ratón por encima. */
function lineaDatosRecibo(r) {
  const d = datosRecibo(r);
  if (!d) return '';
  const e = ESTATUS_RECIBO_REPORTE[estadoEnReporte(d.estatus)];
  const texto = [d.monto !== null && `<b class="recibo-monto">${montoRecibo(d.monto, d.moneda)}</b>`,
    d.folio && `folio ${esc(d.folio)}`].filter(Boolean).join(' · ');
  if (!texto && !e) return '';
  const del = d.fechaReporte ? ` del ${fechaLarga(fechaISO(new Date(d.fechaReporte)))}` : '';
  return `<span class="table-sub recibo-datos" title="Según el reporte de la aseguradora${del}">${texto}`
    + `${e ? ` <span class="pill ${e.clase} pill-sm">${e.txt}</span>` : ''}</span>`;
}

// Fecha local + n meses, con el día recortado al último del mes: un mes antes
// del 31 de marzo es el 28 (o 29) de febrero, no el 3 de marzo.
function sumarMeses(iso, n) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  const ultimo = new Date(y, m - 1 + n + 1, 0).getDate();
  return fechaISO(new Date(y, m - 1 + n, Math.min(d, ultimo)));
}

/* Los recibos de una póliza con fecha entre `desde` y `hasta` (ISO), del más
   nuevo al más viejo. El que cae en la fecha de inicio es el primero de la
   vigencia y cuenta; el que cae en la de vencimiento no: ese es el de la
   renovación. Cada uno se calcula desde el vencimiento y no del anterior,
   para que un día 31 recortado en febrero no se quede en 28 el resto del año. */
function recibosDe(p, desde, hasta) {
  const meses = MESES_RECIBO[p.forma_pago];
  if (!meses || !VIVA(p) || !p.fecha_vencimiento) return [];
  const venc = p.fecha_vencimiento;
  const inicio = String(p.fecha_inicio || '').slice(0, 10);
  // Recibos por vigencia: los de un año, salvo que empezara hace menos de un
  // año. Sin esto, el primero de una vigencia de 6 meses salía «7 de 12».
  // Una `fecha_inicio` de hace años es la de la primera contratación: ahí
  // la vigencia es de un año y el número da la vuelta cada `de`.
  let de = 12 / meses;
  if (inicio && inicio > sumarMeses(venc, -12)) {
    let n = 0;
    while (n < de && sumarMeses(venc, -(n + 1) * meses) >= inicio) n++;
    de = n || 1;
  }
  const lista = [];
  // Tope de vueltas por si una fecha viene rota: una póliza mensual a 20 años
  // da 240, muy lejos de 1,200.
  for (let k = 1; k <= 1200; k++) {
    const fecha = sumarMeses(venc, -k * meses);
    if (fecha < desde || (inicio && fecha < inicio)) break;
    if (fecha <= hasta) lista.push({ poliza: p, fecha, numero: de - ((k - 1) % de), de });
  }
  return lista;
}

function estadoRecibo(r) {
  if (PAGADOS_AQUI.has(claveRecibo(r.poliza.id, r.fecha))) return 'pagado';
  if (AUTOMATICOS_AQUI.has(r.poliza.id)) return 'automatico';
  return 'pendiente';
}

/* Los vencidos de hasta DIAS_GRACIA días que nadie ha marcado como pagados y
   los que vencen en los próximos `diasAdelante`, del más viejo al más nuevo.
   Lo marcado en esta visita sigue en la lista, con su «Deshacer». */
function recibosPorCobrar(diasAdelante) {
  const desde = diasDesde(-DIAS_GRACIA);
  const hasta = diasDesde(diasAdelante);
  return CARTERA.polizas
    .filter((p) => !p.cobro_automatico || AUTOMATICOS_AQUI.has(p.id))
    .flatMap((p) => recibosDe(p, desde, hasta))
    .filter((r) => {
      const k = claveRecibo(r.poliza.id, r.fecha);
      return !CARTERA.pagados.has(k) || PAGADOS_AQUI.has(k);
    })
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}
const pendientesDeCobro = (diasAdelante) =>
  recibosPorCobrar(diasAdelante).filter((r) => estadoRecibo(r) === 'pendiente');

// Los marcados como pagados en otra visita, para el pie de Cobranza. Sin esto
// un «Ya pagó» por error no tenía vuelta después de recargar: el recibo
// desaparecía y la póliza se podía quedar sin cobrar.
function recibosYaPagados() {
  const desde = diasDesde(-DIAS_GRACIA);
  const hasta = diasDesde(DIAS_COBRANZA);
  return CARTERA.polizas
    .filter((p) => !p.cobro_automatico || AUTOMATICOS_AQUI.has(p.id))
    .flatMap((p) => recibosDe(p, desde, hasta))
    .filter((r) => {
      const k = claveRecibo(r.poliza.id, r.fecha);
      return CARTERA.pagados.has(k) && !PAGADOS_AQUI.has(k);
    })
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}

// Sin pólizas que se paguen en recibos, «Mi día» no enseña el bloque: a un
// agente con todo anual, o todo con cargo automático, no le toca cobrar nada.
const hayRecibos = () => CARTERA.polizas.some((p) => VIVA(p) && MESES_RECIBO[p.forma_pago]
  && (!p.cobro_automatico || AUTOMATICOS_AQUI.has(p.id)));

/* Debajo del nombre, como el «Recordar» de las renovaciones, y con la misma
   etiqueta: con «Recordar pago», en el celular ya no cabía «Ya pagó» al lado
   y los tres botones quedaban uno debajo de otro. «Ya pagó» y «Tiene cargo
   automático» solo salen si existe la tabla de recibos (CARTERA.recibosOk). */
function accionesRecibo(r) {
  const p = r.poliza;
  const datos = `data-poliza="${esc(p.id)}" data-fecha="${esc(r.fecha)}"`;
  const estado = estadoRecibo(r);
  let controles;
  if (estado === 'pagado') {
    controles = `<span class="pill pill-ok pill-sm"><i class="fas fa-check"></i> Pagado</span>
      <button class="btn btn-ghost btn-sm" type="button" data-recibo-accion="despagar" ${datos}>Deshacer</button>`;
  } else if (estado === 'automatico') {
    controles = `<span class="pill pill-off pill-sm"><i class="fas fa-credit-card"></i> Cargo automático</span>
      <button class="btn btn-ghost btn-sm" type="button" data-recibo-accion="manual" ${datos}>Deshacer</button>`;
  } else {
    const href = waLink(p.cliente_telefono, mensajeCobro(r));
    controles = (href
      ? `<a class="btn btn-wa btn-sm btn-recordar" target="_blank" rel="noopener"
            href="${esc(href)}" data-recordar="${esc(p.id)}" data-recibo="${esc(r.fecha)}"
            title="Abre WhatsApp con el recordatorio de pago ya escrito. Lo revisas y lo envías tú."
            aria-label="Recordarle a ${esc(p.cliente_nombre)} el pago de su recibo por WhatsApp">
           <i class="fab fa-whatsapp"></i> Recordar</a>`
      : '<span class="tabla-sub">Sin teléfono</span>')
      + (CARTERA.recibosOk ? `
        <button class="btn btn-outline btn-sm" type="button" data-recibo-accion="pagado" ${datos}>
          <i class="fas fa-check"></i> Ya pagó</button>
        <button class="btn btn-ghost btn-sm" type="button" data-recibo-accion="automatico" ${datos}
          title="Se cobra sola con cargo a tarjeta o cuenta: sus recibos ya no saldrán aquí.">
          <i class="fas fa-credit-card"></i> Tiene cargo automático</button>` : '');
  }
  return `<div class="recordar">${controles}${lineaUltimoContacto(p)}</div>`;
}

function itemRecibo(r, conAgente) {
  const p = r.poliza;
  const d = diasPara(r.fecha);
  const pendiente = estadoRecibo(r) === 'pendiente';
  return `<li class="cita-item vence-item${pendiente ? '' : ' recibo-listo'}">
    <div class="cita-fecha${d < 0 && pendiente ? ' vencida' : ''}">
      <span class="cita-dia">${fechaCorta(r.fecha)}</span>
      <span class="cita-hora">${d < 0 ? 'vencido' : d === 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} d`}</span>
    </div>
    <div class="cita-cuerpo">
      <strong>${esc(p.cliente_nombre)}</strong>
      <span class="table-sub">${conAgente && p.agente_nombre ? `${esc(p.agente_nombre)} · ` : ''}${esc((RAMOS[p.ramo] || {}).label || p.ramo)} ·
        <span class="vence-poliza">póliza ${esc(p.numero_poliza)}</span> · ${esc(p.forma_pago)}, recibo ${r.numero} de ${r.de}</span>
      ${lineaDatosRecibo(r)}
      ${accionesRecibo(r)}
    </div>
  </li>`;
}

// «Mi día»: lo vencido sin marcar y lo de los próximos 7 días.
function bloqueRecibosHoy() {
  if (!CARTERA.cargado || CARTERA.error) return '';   // ya lo avisa el bloque de pólizas
  const lista = recibosPorCobrar(DIAS_VENCEN_HOY);
  const total = pendientesDeCobro(DIAS_COBRANZA).length;
  const mas = total ? `<button class="btn btn-ghost btn-sm vencen-mas" type="button"
      onclick="irASeccion('cartera', 'cobranza')">Ver toda la cobranza (${total})</button>` : '';
  return (lista.length
    ? `<ul class="lista-citas">${lista.map((r) => itemRecibo(r, false)).join('')}</ul>`
    : `<p class="admin-vacio">Ningún recibo por cobrar en los próximos ${DIAS_VENCEN_HOY} días.</p>`) + mas;
}

// La pestaña Cobranza de Cartera, en los dos paneles. Debajo de la lista, lo
// que no sale en ella y se puede regresar: los recibos ya marcados como
// pagados y las pólizas con cargo automático.
function cuerpoCobranza(conAgente) {
  const lista = recibosPorCobrar(DIAS_COBRANZA);
  const pagados = recibosYaPagados();
  const automaticas = CARTERA.polizas.filter((p) =>
    p.cobro_automatico && !AUTOMATICOS_AQUI.has(p.id) && VIVA(p) && MESES_RECIBO[p.forma_pago]);
  const quien = (p) => `${esc(p.cliente_nombre)} · ${conAgente && p.agente_nombre ? `${esc(p.agente_nombre)} · ` : ''}`
    + `${esc((RAMOS[p.ramo] || {}).label || p.ramo)} · <span class="vence-poliza">póliza ${esc(p.numero_poliza)}</span>`;
  return `
    <p class="grafica-sub">Recibos de las pólizas que se pagan por mes, trimestre o semestre: los
      vencidos que nadie ha marcado como pagados (hasta ${DIAS_GRACIA} días) y los que vencen en los
      próximos ${DIAS_COBRANZA}. Las de pago anual no salen aquí: su recibo llega con la renovación.</p>
    ${CARTERA.recibosOk && window.sbClient ? `<div class="cobranza-reporte">
      <span><i class="fas fa-file-excel"></i>¿Ya bajaste «Pólizas pendientes» del portal de GNP?
        Súbelo y los recibos pagados se marcan solos.</span>
      <button class="btn btn-outline btn-sm" type="button" onclick="abrirReporteGNP()">
        <i class="fas fa-file-import"></i> Subir reporte</button>
    </div>` : ''}
    ${lista.length ? `<ul class="lista-citas">${lista.map((r) => itemRecibo(r, conAgente)).join('')}</ul>`
                   : '<p class="admin-vacio">Ningún recibo por cobrar.</p>'}
    ${pagados.length ? `<div class="cobranza-pie">
      <p class="admin-nota"><i class="fas fa-check"></i>
        ${pagados.length === 1
          ? 'Este recibo ya está marcado como pagado; si fue por error'
          : `Estos ${pagados.length} recibos ya están marcados como pagados; si alguno fue por error`},
        «Deshacer» lo regresa a la lista:</p>
      <ul>${pagados.map((r) => { const d = datosRecibo(r); return `<li>
        <span>${fechaCorta(r.fecha)} · ${quien(r.poliza)}${d && d.monto !== null ? ` · ${montoRecibo(d.monto, d.moneda)}` : ''}</span>
        <button class="btn btn-ghost btn-sm" type="button" data-recibo-accion="despagar"
                data-poliza="${esc(r.poliza.id)}" data-fecha="${esc(r.fecha)}">Deshacer</button>
      </li>`; }).join('')}</ul>
    </div>` : ''}
    ${automaticas.length ? `<div class="cobranza-pie">
      <p class="admin-nota"><i class="fas fa-credit-card"></i>
        ${automaticas.length === 1 ? 'Esta póliza se cobra' : `Estas ${automaticas.length} pólizas se cobran`}
        con cargo automático y sus recibos no salen en la lista:</p>
      <ul>${automaticas.map((p) => `<li>
        <span>${quien(p)}</span>
        <button class="btn btn-ghost btn-sm" type="button" data-recibo-accion="manual"
                data-poliza="${esc(p.id)}">Quitar</button>
      </li>`).join('')}</ul>
    </div>` : ''}`;
}

/* Repinta lo de recibos que esté a la vista: el bloque de «Mi día» y la
   pestaña Cobranza con su conteo. Se llama al llegar la cartera y después de
   cada marca. */
function repintarRecibos() {
  const s = $('#paRecibos');
  if (s) s.classList.toggle('oculto', !(CARTERA.cargado && !CARTERA.error && hayRecibos()));
  const cuerpo = $('#paRecibosCuerpo');
  if (cuerpo) cuerpo.innerHTML = bloqueRecibosHoy();
  const panel = $('[data-panel="cobranza"]');
  if (panel) panel.innerHTML = cuerpoCobranza(!!$('#pdMain'));
  const tab = $('.tab-btn[data-tab="cobranza"]');
  if (tab) tab.textContent = `Cobranza (${pendientesDeCobro(DIAS_COBRANZA).length})`;
}

/* «Ya pagó», «Tiene cargo automático» y sus «Deshacer». Delegado en el
   documento, como «Recordar», porque las listas se repintan. */
async function accionRecibo(ev) {
  const b = ev.target.closest && ev.target.closest('[data-recibo-accion]');
  if (!b || b.disabled) return;
  const p = CARTERA.polizas.find((x) => String(x.id) === b.dataset.poliza);
  if (!p) return;
  if (!window.sbClient) { showToast('Sin conexión a la base no se puede guardar.', 'error'); return; }
  const accion = b.dataset.reciboAccion;
  const fecha = b.dataset.fecha || '';
  const clave = claveRecibo(p.id, fecha);
  b.disabled = true;
  try {
    if (accion === 'pagado') {
      const { error } = await sbClient.from('recibos_pagados')
        .insert({ poliza_id: p.id, fecha_recibo: fecha });
      // 23505: ya estaba marcado (desde otra pestaña, o lo marcó el Director).
      if (error && error.code !== '23505') throw error;
      CARTERA.pagados.add(clave);
      CARTERA.pagadosEn.set(clave, Date.now());
      PAGADOS_AQUI.add(clave);
    } else if (accion === 'despagar') {
      const { error } = await sbClient.from('recibos_pagados').delete()
        .eq('poliza_id', p.id).eq('fecha_recibo', fecha);
      if (error) throw error;
      CARTERA.pagados.delete(clave);
      CARTERA.pagadosEn.delete(clave);
      PAGADOS_AQUI.delete(clave);
    } else {
      const valor = accion === 'automatico';
      // Con `.select()` para saber si cambió de verdad: un update que el RLS
      // no deja pasar no da error, solo no toca ninguna fila.
      const { data, error } = await sbClient.from('polizas')
        .update({ cobro_automatico: valor }).eq('id', p.id).select('id');
      if (error) throw error;
      if (!data || !data.length) throw new Error('no tienes permiso para cambiar esta póliza');
      p.cobro_automatico = valor;
      if (valor) AUTOMATICOS_AQUI.add(p.id); else AUTOMATICOS_AQUI.delete(p.id);
    }
    repintarRecibos();
  } catch (e) {
    b.disabled = false;
    showToast('No se pudo guardar: ' + (e.message || 'error'), 'error');
  }
}
document.addEventListener('click', accionRecibo);

/* Los recibos marcados como pagados de la ventana que se enseña. Nunca lanza:
   si la tabla todavía no existe (falta correr db/15_recibos.sql), la cartera
   carga igual y Cobranza enseña los recibos sin dejar marcarlos. */
async function leerRecibosPagados() {
  try {
    const { data, error } = await sbClient.from('recibos_pagados')
      .select('poliza_id, fecha_recibo, created_at').gte('fecha_recibo', diasDesde(-DIAS_GRACIA));
    if (error) throw error;
    const filas = (data || []).map((r) =>
      [claveRecibo(r.poliza_id, String(r.fecha_recibo).slice(0, 10)), Date.parse(r.created_at) || 0]);
    CARTERA.pagados = new Set(filas.map(([k]) => k));
    CARTERA.pagadosEn = new Map(filas);
    CARTERA.recibosOk = true;
  } catch (e) {
    CARTERA.pagados = new Set();
    CARTERA.pagadosEn = new Map();
    CARTERA.recibosOk = false;
    console.warn('Recibos pagados (¿falta db/15_recibos.sql?):', e.message || e);
  }
}

/* PostgREST corta cada respuesta en 1,000 filas (el «Max rows» de Supabase)
   y no avisa: la lista llega completa en apariencia. Lo que puede pasar de
   ahí se pide por páginas. La consulta va ordenada, o las páginas se pisan. */
async function leerPaginado(consulta, tam = 1000) {
  const filas = [];
  for (let desde = 0; ; desde += tam) {
    const { data, error } = await consulta().range(desde, desde + tam - 1);
    if (error) throw error;
    filas.push(...(data || []));
    if (!data || data.length < tam) return filas;
  }
}

/* Monto, folio y estatus de los recibos, desde el más viejo que se enseña y
   sin tope hacia adelante: el reporte trae también los que aún no vencen, y
   para saber si uno cambió hay que tener lo guardado. Cada póliza tiene a lo
   sumo doce. Nunca lanza: sin la tabla (falta db/16_recibos_reporte.sql), la
   cartera carga igual y el reporte no guarda montos. */
async function leerRecibosReporte() {
  try {
    const filas = await leerPaginado(() => sbClient.from('recibos_reporte')
      .select('poliza_id, fecha_recibo, folio, monto, moneda, estatus, fecha_reporte')
      .gte('fecha_recibo', diasDesde(-DIAS_GRACIA))
      .order('poliza_id').order('fecha_recibo'));
    CARTERA.datos = new Map(filas.map((r) => [claveRecibo(r.poliza_id, String(r.fecha_recibo).slice(0, 10)), {
      folio: r.folio || '', estatus: r.estatus || '',
      monto: r.monto === null || r.monto === undefined ? null : Number(r.monto), moneda: r.moneda || null,
      fechaReporte: Date.parse(r.fecha_reporte) || 0,
    }]));
    CARTERA.datosOk = true;
  } catch (e) {
    CARTERA.datos = new Map();
    CARTERA.datosOk = false;
    console.warn('Montos de los recibos (¿falta db/16_recibos_reporte.sql?):', e.message || e);
  }
}

async function cargarCartera() {
  if (!window.sbClient) { CARTERA.error = 'Sin conexión a la base.'; CARTERA.cargado = true; return; }
  try {
    const [pol, opo] = await Promise.all([
      sbClient.from('v_polizas_detalle').select('*').order('fecha_vencimiento'),
      // Abiertas = las que todavía hay que trabajar. Los valores del CHECK son
      // nueva / en_proceso / ganada / descartada; no existe 'abierta'.
      sbClient.from('v_oportunidades_detalle').select('*').in('estatus', ['nueva', 'en_proceso']),
      leerRecibosPagados(),   // no lanza: sin su tabla, la cartera carga igual
      leerRecibosReporte(),   // tampoco
    ]);
    if (pol.error) throw pol.error;
    if (opo.error) throw opo.error;
    CARTERA.polizas = pol.data || [];
    CARTERA.oportunidades = opo.data || [];
    CARTERA.error = '';
  } catch (e) {
    CARTERA.error = e.message || 'No se pudo leer la cartera.';
    console.warn('Cartera:', e);
  }
  CARTERA.cargado = true;
}

/* Una sola plantilla para los dos paneles. `conAgente` agrega la columna de
   quién es cada póliza: al Director le importa, al agente le sobra. */
function seccionCartera(conAgente) {
  if (!CARTERA.cargado) return '<p class="admin-vacio"><i class="fas fa-spinner fa-spin"></i> Cargando cartera…</p>';
  if (CARTERA.error) return `<p class="admin-vacio">${esc(CARTERA.error)}</p>`;

  const pol = CARTERA.polizas;
  const vivas = pol.filter((p) => p.estatus === 'activa' || p.estatus === 'por_vencer');
  const prima = vivas.reduce((s, p) => s + Number(p.prima_anual || 0), 0);
  const comision = vivas.reduce((s, p) => s + Number(p.prima_anual || 0) * Number(p.comision_pct || 0) / 100, 0);
  const porVencer = vivas.filter((p) => { const d = diasPara(p.fecha_vencimiento); return d >= 0 && d <= 60; });
  const clientes = new Set(pol.map((p) => p.cliente_id)).size;

  const filaPoliza = (p) => {
    const e = ESTATUS_POLIZA[p.estatus] || { txt: p.estatus, clase: 'pill-off' };
    return `<tr>
      <td><b>${esc(p.cliente_nombre)}</b>${conAgente ? `<br><span class="tabla-sub">${esc(p.agente_nombre || '')}</span>` : ''}</td>
      <td>${esc((RAMOS[p.ramo] || {}).label || p.ramo)}</td>
      <td class="col-num">${esc(p.numero_poliza)}</td>
      <td class="col-num">${money(p.prima_anual)}</td>
      <td>${fechaCorta(p.fecha_vencimiento)}</td>
      <td><span class="pill ${e.clase} pill-sm">${e.txt}</span></td>
    </tr>`;
  };

  const filaVence = (p) => {
    const d = diasPara(p.fecha_vencimiento);
    return `<tr>
      <td><b>${esc(p.cliente_nombre)}</b>${conAgente ? `<br><span class="tabla-sub">${esc(p.agente_nombre || '')}</span>` : ''}
        ${botonRecordar(p)}</td>
      <td>${esc((RAMOS[p.ramo] || {}).label || p.ramo)}</td>
      <td class="col-num">${money(p.prima_anual)}</td>
      <td>${fechaCorta(p.fecha_vencimiento)}</td>
      <td><span class="pill ${d <= 15 ? 'pill-err' : d <= 30 ? 'pill-warn' : 'pill-off'} pill-sm">
            ${d < 0 ? 'vencida' : d === 0 ? 'hoy' : `en ${d} d`}</span></td>
    </tr>`;
  };

  const filaOportunidad = (o) => {
    const t = OPORTUNIDAD_ETIQUETA[o.tipo] || { txt: o.tipo, clase: 'pill-off' };
    return `<tr>
      <td><b>${esc(o.cliente_nombre)}</b>${conAgente ? `<br><span class="tabla-sub">${esc(o.agente_nombre || '')}</span>` : ''}</td>
      <td><span class="pill ${t.clase} pill-sm">${t.txt}</span></td>
      <td>${o.ramo_sugerido ? esc((RAMOS[o.ramo_sugerido] || {}).label || o.ramo_sugerido) : '—'}</td>
      <td class="tabla-motivo">${esc(o.motivo)}</td>
      <td class="col-num">${o.valor_estimado ? money(o.valor_estimado) : '—'}</td>
    </tr>`;
  };

  const tabla = (cabeceras, filas, vacio) => filas.length
    ? `<div class="admin-table-wrap"><table class="admin-table">
         <thead><tr>${cabeceras.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
         <tbody>${filas.join('')}</tbody></table></div>`
    : `<p class="admin-vacio">${vacio}</p>`;

  const colCliente = conAgente ? 'Cliente / Agente' : 'Cliente';

  return `
    <h1 class="admin-page-title">Cartera</h1>
    <p class="admin-page-sub">Las pólizas que ya vendiste, y a quién conviene hablarle</p>

    <div class="admin-acciones-top">
      <button class="btn btn-acento btn-sm" onclick="abrirImportador()">
        <i class="fas fa-file-arrow-up"></i> Importar de Excel
      </button>
    </div>

    <div class="kpi-grid">
      ${kpi('fa-file-contract', 'Pólizas vigentes', vivas.length, `${pol.length} en total`)}
      ${kpi('fa-users', 'Clientes', clientes, 'con al menos una póliza')}
      ${kpi('fa-coins', 'Prima anual', money(prima), 'de las vigentes')}
      ${kpi('fa-hand-holding-dollar', 'Comisión estimada', money(comision), 'sobre la prima vigente')}
      ${kpi('fa-clock', 'Vencen en 60 días', porVencer.length, 'requieren contacto', porVencer.length ? 'alerta' : '')}
      ${kpi('fa-lightbulb', 'Oportunidades', CARTERA.oportunidades.length, 'detectadas por el sistema')}
    </div>

    <div class="tabs-bar">
      <button class="tab-btn activo" data-tab="polizas">Pólizas (${pol.length})</button>
      <button class="tab-btn" data-tab="vencen">Por vencer (${porVencer.length})</button>
      <button class="tab-btn" data-tab="cobranza">Cobranza (${pendientesDeCobro(DIAS_COBRANZA).length})</button>
      <button class="tab-btn" data-tab="oport">Oportunidades (${CARTERA.oportunidades.length})</button>
    </div>

    <section class="admin-card" data-panel="polizas">
      ${tabla([colCliente, 'Ramo', 'Póliza', 'Prima', 'Vence', 'Estatus'],
              pol.map(filaPoliza),
              'No hay pólizas todavía. Usa «Importar de Excel» para subir la cartera que ya tienes.')}
    </section>

    <section class="admin-card oculto" data-panel="vencen">
      ${tabla([colCliente, 'Ramo', 'Prima', 'Vence', 'Faltan'],
              porVencer.map(filaVence),
              'Nada vence en los próximos 60 días.')}
    </section>

    <section class="admin-card oculto" data-panel="cobranza">${cuerpoCobranza(conAgente)}</section>

    <section class="admin-card oculto" data-panel="oport">
      ${tabla([colCliente, 'Tipo', 'Ramo sugerido', 'Por qué', 'Valor est.'],
              CARTERA.oportunidades.map(filaOportunidad),
              'Sin oportunidades abiertas. Se generan solas a partir de las pólizas.')}
      <p class="admin-nota"><i class="fas fa-circle-info"></i>
        Las detecta un motor de reglas en la base: venta cruzada a vida o gastos
        médicos, pólizas que vencen sin contacto reciente, y clientes con una
        sola póliza desde hace tiempo.</p>
    </section>`;
}

/* Mismo patrón que la moderación de reseñas, scoped a `.tabs-bar` para no
   enganchar botones de otra sección que siga en el DOM. */
function activarTabsCartera() {
  const btns = $$('.tabs-bar .tab-btn[data-tab]');
  btns.forEach((b) => b.addEventListener('click', () => {
    btns.forEach((x) => x.classList.toggle('activo', x === b));
    $$('[data-panel]').forEach((p) => p.classList.toggle('oculto', p.dataset.panel !== b.dataset.tab));
  }));
}

/* ===========================================================================
   20. Importadores: la cartera y el reporte de recibos pendientes

   El equipo tiene su cartera en Excel. Sin esto el CRM arranca vacío y nadie
   captura cientos de pólizas a mano — está anotado como el mayor riesgo de
   adopción del proyecto.

   Se leen .xlsx y CSV, sin librerías (23-dic-2026). Antes era solo CSV: leer
   Excel parecía obligar a meter SheetJS, ~400 KB de código ajeno en una
   página que maneja datos de clientes, para ahorrar un «Guardar como» que se
   hacía una vez. El reporte de recibos cambió la cuenta: se sube cada semana,
   y un «Guardar como» semanal es justo el paso que hace que nadie lo use. Un
   .xlsx es un .zip con XML adentro, y el navegador ya trae lo necesario para
   abrirlo: DecompressionStream y DOMParser.
   =========================================================================== */

/* ── Leer el archivo, venga como venga ──────────────────────────────────────
   Devuelve las filas como listas de texto. Reconoce:
   · .xlsx — se lee la primera hoja visible.
   · el «.xls» que en realidad es una página con una tabla, o texto separado
     por tabuladores: así exportan muchos portales.
   · CSV, separado por comas o por punto y coma.
   El .xls binario de Excel 97-2003 no: hay que abrirlo y guardarlo como
   .xlsx. Uno protegido con contraseña llega igual, y tampoco se puede leer. */
async function leerTabla(archivo) {
  const buf = await archivo.arrayBuffer();
  const b = new Uint8Array(buf.slice(0, 4));
  if (b[0] === 0x50 && b[1] === 0x4b) return leerXLSX(buf);             // «PK»: un .zip
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) {
    throw errorAmigable('Es un Excel antiguo (.xls) o protegido con contraseña. Ábrelo en Excel, '
      + 'guárdalo como .xlsx y vuelve a subirlo.');
  }
  const texto = decodificarTexto(buf);
  return /<table[\s>]/i.test(texto) ? leerTablaHTML(texto) : parsearCSV(texto);
}

// Un error con un texto que se le puede enseñar al usuario tal cual. Los
// demás (un XML roto, un fallo del navegador) se quedan en «no se pudo leer».
const errorAmigable = (texto) => Object.assign(new Error(texto), { amigable: true });

// Las filas vacías fuera, pero cada fila trae en `.n` su número en la hoja:
// el «Fila 13» de un aviso tiene que ser la fila 13 que el agente ve en
// Excel, aunque arriba haya un título y un renglón en blanco.
const sinVacias = (filas) => filas.filter((f) => f.some((c) => String(c).trim() !== ''));

function avisoLectura(caja, e) {
  console.warn('No se pudo leer el archivo:', e);
  caja.innerHTML = `<p class="imp-error">${esc(e && e.amigable ? e.message
    : 'No se pudo leer el archivo. Si es un Excel, ábrelo y guárdalo de nuevo como .xlsx.')}</p>`;
}

/* El recuadro abre el selector de archivos al tocarlo y, en la computadora,
   también acepta que le suelten el archivo encima. El selector se vacía al
   elegir: si no, volver a elegir el mismo archivo no avisa de nada. */
function engancharArchivo(recuadro, input, alElegir) {
  input.addEventListener('change', () => {
    const f = input.files[0];
    input.value = '';
    if (f) alElegir(f);
  });
  recuadro.addEventListener('dragover', (ev) => { ev.preventDefault(); recuadro.classList.add('imp-encima'); });
  recuadro.addEventListener('dragleave', () => recuadro.classList.remove('imp-encima'));
  recuadro.addEventListener('drop', (ev) => {
    ev.preventDefault();
    recuadro.classList.remove('imp-encima');
    const f = ev.dataTransfer.files[0];
    if (f) alElegir(f);
  });
}

/* UTF-8 si lo es; si no, Windows-1252, que es como guarda Excel en Windows un
   «CSV» a secas. Leído siempre como UTF-8, «Méndez» llegaba como «M�ndez».
   Y UTF-16 si trae su marca, que es como sale el «Texto Unicode» de Excel. */
function decodificarTexto(buf) {
  const b = new Uint8Array(buf.slice(0, 2));
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}

// De una página con tablas, la que tenga más filas: la de los datos, no la
// del membrete del reporte. DOMParser no ejecuta nada de lo que traiga.
function leerTablaHTML(texto) {
  const doc = new DOMParser().parseFromString(texto, 'text/html');
  const tabla = [...doc.querySelectorAll('table')].sort((a, b) => b.rows.length - a.rows.length)[0];
  if (!tabla) return [];
  return sinVacias([...tabla.rows].map((tr, i) =>
    Object.assign([...tr.cells].map((c) => c.textContent.replace(/\s+/g, ' ').trim()), { n: i + 1 })));
}

/* Un .zip se lee por el índice que trae al final: dónde empieza cada archivo
   y cuánto mide comprimido. Devuelve una función que da el texto de un archivo
   interno, o null si no existe. */
async function abrirZip(buf) {
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const danado = () => errorAmigable('El archivo está dañado o no es un Excel (.xlsx).');
  // El índice termina con la firma 0x06054b50, a la que puede seguir un
  // comentario de hasta 64 KB: se busca de atrás hacia adelante.
  let fin = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw danado();
  const archivos = new Map();
  let p = dv.getUint32(fin + 16, true);
  for (let k = dv.getUint16(fin + 10, true); k > 0; k--) {
    if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) throw danado();
    const largo = dv.getUint16(p + 28, true);
    const nombre = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + largo))
      .replace(/\\/g, '/').replace(/^\//, '');
    archivos.set(nombre, { metodo: dv.getUint16(p + 10, true),
      tam: dv.getUint32(p + 20, true), local: dv.getUint32(p + 42, true) });
    p += 46 + largo + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return async (nombre) => {
    const a = archivos.get(nombre);
    if (!a) return null;
    if (a.local + 30 > u8.length || dv.getUint32(a.local, true) !== 0x04034b50) throw danado();
    // Los datos van tras la cabecera local, cuyo nombre y campo «extra»
    // pueden medir distinto que en el índice.
    const ini = a.local + 30 + dv.getUint16(a.local + 26, true) + dv.getUint16(a.local + 28, true);
    const datos = u8.subarray(ini, ini + a.tam);
    if (a.metodo === 0) return new TextDecoder().decode(datos);
    if (a.metodo !== 8) throw danado();
    let flujo;
    try { flujo = new Blob([datos]).stream().pipeThrough(new DecompressionStream('deflate-raw')); }
    catch (e) {
      throw errorAmigable('Este navegador no puede abrir archivos .xlsx. Actualízalo, o guarda el '
        + 'archivo como CSV y súbelo así.');
    }
    return new Response(flujo).text();
  };
}

// Una ruta de las «relaciones» de un .xlsx, resuelta contra la carpeta de
// quien la nombra: «worksheets/sheet1.xml» desde «xl/» es «xl/worksheets/…».
function rutaZip(dir, destino) {
  const partes = [];
  (destino.startsWith('/') ? destino.slice(1) : dir + destino).split('/').forEach((s) => {
    if (s === '..') partes.pop(); else if (s && s !== '.') partes.push(s);
  });
  return partes.join('/');
}

// «AB12» → 27: la columna, contada desde 0.
const columnaXLSX = (ref) => [...ref.replace(/\d+$/, '').toUpperCase()]
  .reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1;

// El texto de una celda o de un texto compartido: sus <t>, sin las lecturas
// fonéticas (<rPh>) que Excel guarda junto a algunos textos.
const textoXML = (n) => [...n.getElementsByTagNameNS('*', 't')]
  .filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');

/* Excel cuenta las fechas en días desde el 30-dic-1899 (desde el 1-ene-1904 en
   los libros «1904» de Mac). Se cuenta en UTC a propósito: es aritmética de
   calendario, sin hora, y así el horario local no la mueve. Fuera de 1950 a
   2099 no se toma como fecha: un 5 suelto no es el 4 de enero de 1900. */
function serialAFecha(n, d1904) {
  if (!Number.isFinite(n)) return null;
  const d = new Date(Date.UTC(d1904 ? 1904 : 1899, d1904 ? 0 : 11, d1904 ? 1 : 30) + Math.floor(n) * 86400000);
  const y = d.getUTCFullYear();
  if (y < 1950 || y > 2099) return null;
  return `${y}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/* Qué estilos de celda son fecha y cuáles porcentaje. Excel guarda una fecha
   como un número con formato de fecha: sin mirar el estilo, «15/12/2026»
   llegaba como 46371. Los formatos 14 a 17, 22, 27 a 36 y 50 a 58 son los de
   fecha que Excel trae de fábrica; el 9 y el 10, los de porcentaje. */
function tiposDeEstilo(estilos) {
  if (!estilos) return [];
  const propios = new Map([...estilos.getElementsByTagNameNS('*', 'numFmt')]
    .map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') || '']));
  const xfs = estilos.getElementsByTagNameNS('*', 'cellXfs')[0];
  return (xfs ? [...xfs.children].filter((e) => e.localName === 'xf') : []).map((xf) => {
    const id = Number(xf.getAttribute('numFmtId') || 0);
    if (id === 9 || id === 10) return 'pct';
    if ((id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58)) return 'fecha';
    // De un formato propio se quita lo que va entre comillas, lo escapado y
    // lo que va entre corchetes (colores, moneda) antes de buscarle d, m o y.
    const codigo = (propios.get(id) || '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
    if (codigo.includes('%')) return 'pct';
    return /[dmy]/i.test(codigo) ? 'fecha' : '';
  });
}

function valorCelda(c, textos, tipos, d1904) {
  const hijo = (nombre) => [...c.children].find((e) => e.localName === nombre);
  const t = c.getAttribute('t') || 'n';
  const crudo = hijo('v') ? hijo('v').textContent : '';
  if (t === 's') return textos[Number(crudo)] ?? '';
  if (t === 'inlineStr') return hijo('is') ? textoXML(hijo('is')) : '';
  if (t === 'e') return '';                              // #N/A, #¡VALOR!…
  if (t === 'b') return crudo === '1' ? 'VERDADERO' : 'FALSO';
  if (t !== 'n' || crudo === '') return crudo;           // texto de fórmula, o fecha ISO
  const n = Number(crudo);
  const tipo = tipos[Number(c.getAttribute('s') || 0)];
  if (tipo === 'fecha') return serialAFecha(n, d1904) || crudo;
  if (tipo === 'pct') return `${+(n * 100).toFixed(6)}%`;
  // Excel guarda 0.1 + 0.2 como 0.30000000000000004: se redondea a 15 cifras.
  return String(+n.toPrecision(15));
}

async function leerXLSX(buf) {
  const leer = await abrirZip(buf);
  const xml = async (ruta) => {
    const t = ruta ? await leer(ruta) : null;
    return t ? new DOMParser().parseFromString(t, 'application/xml') : null;
  };
  // Por nombre local y no por etiqueta: hay programas que escriben <x:row>.
  const todos = (n, nombre) => (n ? [...n.getElementsByTagNameNS('*', nombre)] : []);
  // Las partes del libro se encuentran por sus «relaciones» y no por nombre
  // fijo: no todos los programas las llaman como Excel.
  const relaciones = async (ruta) => {
    const dir = ruta.slice(0, ruta.lastIndexOf('/') + 1);
    return todos(await xml(`${dir}_rels/${ruta.slice(dir.length)}.rels`), 'Relationship').map((r) => ({
      id: r.getAttribute('Id'), tipo: r.getAttribute('Type') || '',
      ruta: rutaZip(dir, r.getAttribute('Target') || ''),
    }));
  };
  const deTipo = (rels, tipo) => (rels.find((r) => r.tipo.endsWith('/' + tipo)) || {}).ruta;

  const rutaLibro = deTipo(await relaciones(''), 'officeDocument') || 'xl/workbook.xml';
  const libro = await xml(rutaLibro);
  if (!libro) throw errorAmigable('El archivo está dañado o no es un Excel (.xlsx).');
  const rels = await relaciones(rutaLibro);
  const hoja = todos(libro, 'sheet').find((s) => !/hidden/i.test(s.getAttribute('state') || ''));
  const rid = hoja && [...hoja.attributes].find((a) =>
    a.localName === 'id' && /relationships/.test(a.namespaceURI || ''));
  const doc = await xml(rid && (rels.find((r) => r.id === rid.value) || {}).ruta);
  if (!doc) throw errorAmigable('El Excel no tiene ninguna hoja con datos.');

  const textos = todos(await xml(deTipo(rels, 'sharedStrings')), 'si').map(textoXML);
  const tipos = tiposDeEstilo(await xml(deTipo(rels, 'styles')));
  const pr = todos(libro, 'workbookPr')[0];
  const d1904 = /^(1|true)$/i.test((pr && pr.getAttribute('date1904')) || '');

  // El número de cada fila es el de la hoja (`r`): las vacías no se escriben.
  let n = 0;
  return sinVacias(todos(doc, 'row').map((row) => {
    n = Number(row.getAttribute('r')) || n + 1;
    const fila = [];
    let col = 0;
    [...row.children].filter((e) => e.localName === 'c').forEach((c) => {
      const ref = c.getAttribute('r');
      if (ref) col = columnaXLSX(ref);
      fila[col++] = valorCelda(c, textos, tipos, d1904);
    });
    return Object.assign(Array.from(fila, (x) => (x == null ? '' : String(x).trim())), { n });
  }));
}

/* Parser de CSV de verdad, no un `split(',')`: los nombres traen comas
   («Pérez, S.A. de C.V.»), las notas traen comillas y saltos de línea, y
   Excel escapa las comillas duplicándolas. */
function parsearCSV(texto) {
  const filas = [];
  let campo = '', fila = [], enComillas = false;
  texto = texto.replace(/^﻿/, '').replace(/\r\n?/g, '\n');  // BOM de Excel + CRLF
  // El separador lo dice la primera línea. Con tabuladores es el «.xls» que
  // en realidad es texto, y ahí una coma es parte del dato: «$9,781.37». Si
  // no, el que más aparezca entre coma y punto y coma, porque Excel usa uno u
  // otro según el idioma de la computadora. Antes valían los dos a la vez, y
  // un punto y coma dentro de un dato partía la fila en dos.
  const linea1 = texto.split('\n', 1)[0].replace(/"[^"]*"/g, '');
  const veces = (c) => linea1.split(c).length - 1;
  const sep = veces('\t') ? '\t' : veces(';') > veces(',') ? ';' : ',';
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (enComillas) {
      if (c === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i++; } else enComillas = false;
      } else campo += c;
    } else if (c === '"') enComillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n') { fila.push(campo); filas.push(fila); fila = []; campo = ''; }
    else campo += c;
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  return sinVacias(filas.map((f, i) => Object.assign(f, { n: i + 1 })));
}

const COLUMNAS_IMPORT = [
  { clave: 'cliente',      etiqueta: 'Cliente',        obligatoria: true  },
  { clave: 'telefono',     etiqueta: 'Teléfono',       obligatoria: false },
  { clave: 'email',        etiqueta: 'Correo',         obligatoria: false },
  { clave: 'rfc',          etiqueta: 'RFC',            obligatoria: false },
  { clave: 'ramo',         etiqueta: 'Ramo',           obligatoria: true  },
  { clave: 'numero',       etiqueta: 'Número póliza',  obligatoria: true  },
  { clave: 'prima',        etiqueta: 'Prima anual',    obligatoria: true  },
  { clave: 'comision',     etiqueta: 'Comisión %',     obligatoria: false },
  { clave: 'inicio',       etiqueta: 'Fecha inicio',   obligatoria: true  },
  { clave: 'vencimiento',  etiqueta: 'Fecha vence',    obligatoria: true  },
  { clave: 'aseguradora',  etiqueta: 'Aseguradora',    obligatoria: false },
  { clave: 'forma_pago',   etiqueta: 'Forma de pago',  obligatoria: false },
];

/* Sinónimos para adivinar el mapeo. Nadie titula sus columnas igual, y
   obligar a renombrar el Excel antes de subirlo mata la adopción. */
const SINONIMOS = {
  cliente:     ['cliente', 'nombre', 'asegurado', 'contratante', 'titular'],
  telefono:    ['telefono', 'teléfono', 'celular', 'whatsapp', 'tel', 'movil', 'móvil'],
  email:       ['email', 'correo', 'e-mail', 'mail'],
  rfc:         ['rfc'],
  ramo:        ['ramo', 'producto', 'tipo', 'linea', 'línea'],
  numero:      ['numero', 'número', 'poliza', 'póliza', 'no. poliza', 'num poliza', 'numero de poliza', 'no poliza'],
  prima:       ['prima', 'prima anual', 'importe', 'monto', 'valor'],
  comision:    ['comision', 'comisión', 'comision %', '% comision', 'porcentaje'],
  inicio:      ['inicio', 'fecha inicio', 'vigencia desde', 'desde', 'emision', 'emisión', 'fecha de inicio'],
  vencimiento: ['vencimiento', 'fecha vencimiento', 'vence', 'vigencia hasta', 'hasta', 'fin', 'fecha fin'],
  aseguradora: ['aseguradora', 'compania', 'compañia', 'compañía', 'empresa'],
  forma_pago:  ['forma de pago', 'forma pago', 'periodicidad', 'pago', 'frecuencia'],
};

const normaliza = (s) => String(s || '').toLowerCase().trim()
  // U+0300–U+036F son los diacríticos que NFD separa de su letra. Van como
  // escapes y no como caracteres literales: literales son invisibles en un
  // editor y cualquier guardado en otra codificación los rompe sin que se note.
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/* Cada dato busca su columna: primero por nombre exacto, todos; después, los
   que falten, una cabecera que CONTENGA el sinónimo, entre las que nadie tomó.
   En ese orden porque, de uno en uno, el «recibo» del folio se quedaba con
   «Estatus del recibo» antes de que el estatus la reclamara: una cabecera no
   puede ser de dos datos. */
function adivinarMapeo(cabeceras, columnas = COLUMNAS_IMPORT, sinonimos = SINONIMOS) {
  const mapa = {};
  const usadas = new Set();
  const cab = cabeceras.map(normaliza);
  const buscar = (clave, coincide) => {
    if (mapa[clave] !== undefined) return;
    const ops = (sinonimos[clave] || []).map(normaliza);
    const i = cab.findIndex((h, j) => h && !usadas.has(j) && ops.some((o) => coincide(h, o)));
    if (i >= 0) { mapa[clave] = i; usadas.add(i); }
  };
  columnas.forEach(({ clave }) => buscar(clave, (h, o) => h === o));
  columnas.forEach(({ clave }) => buscar(clave, (h, o) => h.includes(o)));
  return mapa;
}

// Los reportes suelen traer arriba un título y la fecha. La cabecera es la
// primera fila, de las primeras 15, en la que están las columnas obligatorias.
function buscarCabecera(filas, columnas, sinonimos) {
  for (let i = 0; i < Math.min(15, filas.length); i++) {
    const mapa = adivinarMapeo(filas[i], columnas, sinonimos);
    if (columnas.every((c) => !c.obligatoria || mapa[c.clave] !== undefined)) return i;
  }
  return 0;
}

/* Fechas: Excel en español escupe dd/mm/aaaa, y `new Date()` lo lee como
   mes/día. Se convierte a mano; una fecha mal leída no falla, solo guarda el
   año equivocado, que es peor. Se aceptan también la hora detrás, el mes con
   letra («15-dic-2026»), los separadores con espacios del portal de GNP
   («01 - 12 - 2026») y el número de serie de Excel. Una fecha imposible
   (31 de febrero) se rechaza aquí: en la base tumbaba la importación entera. */
const MESES_LETRA = { ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7,
                      ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12 };
function aFechaISO(v) {
  const s = normaliza(v);
  if (!s) return null;
  let a, mes, d;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/);
  if (m) [, a, mes, d] = m;
  else if ((m = s.match(/^(\d{1,2})\s*[/\-.\s]\s*(\d{1,2}|[a-z]{3,})\.?\s*[/\-.\s]\s*(\d{4}|\d{2})(?!\d)/))) {
    [, d, mes, a] = m;
    if (/[a-z]/.test(mes)) mes = MESES_LETRA[mes.slice(0, 3)];
    if (a.length === 2) a = (Number(a) > 50 ? '19' : '20') + a;
  } else if (/^\d{5}(\.\d+)?$/.test(s)) {
    return serialAFecha(Number(s), false);
  } else return null;
  const f = new Date(Number(a), Number(mes) - 1, Number(d));
  if (!mes || f.getFullYear() !== Number(a) || f.getMonth() !== Number(mes) - 1
      || f.getDate() !== Number(d)) return null;
  return fechaISO(f);
}

const aNumero = (v) => {
  const s = String(v || '').replace(/[^0-9.-]/g, '');
  // Sin un solo dígito no es un número. Sin esta guarda, «noesnumero» pierde
  // todas sus letras, queda en '' y `Number('')` es 0: la basura entraba como
  // prima cero sin que nada avisara, que es peor que rechazarla.
  if (!/\d/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const RAMO_SINONIMOS = {
  auto: ['auto', 'automovil', 'automóvil', 'autos', 'vehiculo', 'vehículo', 'coche', 'flotilla'],
  vida: ['vida', 'vida individual', 'temporal', 'dotal'],
  gastos_medicos: ['gastos medicos', 'gastos médicos', 'gmm', 'salud', 'gastos medicos mayores', 'medico', 'médico'],
  hogar: ['hogar', 'casa', 'casa habitacion', 'casa habitación', 'daños', 'danos'],
  empresarial: ['empresarial', 'empresa', 'negocio', 'pyme', 'responsabilidad civil', 'rc'],
  /* 'ahorro' se le quitó a educativo (1-sep-2026): ahora es un ramo propio y
     dejarlo aquí se lo robaba, porque gana el primero que coincide. A cambio
     entra 'universidad', que es como lo escribe la gente de verdad. */
  educativo: ['educativo', 'educacion', 'educación', 'universitario', 'universidad', 'escolar'],
  fianzas: ['fianzas', 'fianza', 'cumplimiento'],
  /* Van al final a propósito: 'ahorro para la universidad' tiene que caer en
     educativo, no aquí. 'dotal' se queda en vida, que es donde pertenece. */
  ahorro: ['ahorro', 'ahorro protegido', 'inversion', 'inversión', 'trasciende', 'consolida'],
  retiro: ['retiro', 'ppr', 'plan personal de retiro', 'pension', 'pensión', 'jubilacion', 'jubilación'],
  mascotas: ['mascota', 'mascotas', 'veterinario', 'veterinaria'],
};

function aRamo(v) {
  const n = normaliza(v);
  if (!n) return null;
  for (const [ramo, ops] of Object.entries(RAMO_SINONIMOS)) {
    if (ops.some((o) => n === o || n.includes(o))) return ramo;
  }
  return null;
}

const FORMAS_PAGO = ['anual', 'semestral', 'trimestral', 'mensual'];
function aFormaPago(v) {
  const n = normaliza(v);
  return FORMAS_PAGO.find((f) => n.includes(f)) || null;
}

/* Valida una fila y devuelve { ok, datos, errores }. Se valida TODO antes de
   escribir nada: importar la mitad y fallar a media tabla deja al usuario sin
   saber qué entró y qué no. */
function validarFila(celdas, mapa, nFila) {
  const v = (clave) => (mapa[clave] === undefined ? '' : (celdas[mapa[clave]] || '').trim());
  const errores = [];

  const nombre = v('cliente');
  if (!nombre) errores.push('falta el cliente');

  const ramo = aRamo(v('ramo'));
  if (!ramo) errores.push(`ramo no reconocido: «${v('ramo') || 'vacío'}»`);

  const numero = v('numero');
  if (!numero) errores.push('falta el número de póliza');

  const prima = aNumero(v('prima'));
  if (prima === null || prima < 0) errores.push(`prima inválida: «${v('prima') || 'vacío'}»`);

  const inicio = aFechaISO(v('inicio'));
  if (!inicio) errores.push(`fecha de inicio inválida: «${v('inicio') || 'vacío'}»`);

  const vencimiento = aFechaISO(v('vencimiento'));
  if (!vencimiento) errores.push(`fecha de vencimiento inválida: «${v('vencimiento') || 'vacío'}»`);

  // El CHECK `polizas_vigencia_ck` rechaza esto en la base; mejor decirlo aquí.
  if (inicio && vencimiento && vencimiento < inicio) errores.push('vence antes de empezar');

  const comision = aNumero(v('comision'));

  return {
    fila: nFila,
    ok: errores.length === 0,
    errores,
    datos: {
      cliente: { nombre, telefono: v('telefono') || null, email: v('email') || null, rfc: v('rfc') || null },
      poliza: {
        aseguradora: v('aseguradora') || (window.CONFIG && CONFIG.ASEGURADORA) || 'GNP',
        ramo, numero_poliza: numero,
        prima_anual: prima,
        comision_pct: (comision !== null && comision >= 0 && comision <= 100) ? comision : null,
        fecha_inicio: inicio, fecha_vencimiento: vencimiento,
        forma_pago: aFormaPago(v('forma_pago')),
      },
    },
  };
}

/* ── Interfaz del importador ────────────────────────────────────────────────
   Tres pasos en un modal: pegar/elegir archivo → revisar el mapeo y la vista
   previa → importar. El paso del medio existe porque nadie titula sus columnas
   igual, y porque conviene enseñar qué se va a guardar antes de guardarlo.  */
const IMPORT = { filas: [], cabeceras: [], inicio: 0, mapa: {}, validadas: [], agenteId: null };

function abrirImportador() {
  if (!$('#modalImportar')) {
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal-overlay" id="modalImportar">
        <div class="modal modal-ancho">
          <div class="modal-header">
            <h3 class="modal-title">Importar cartera</h3>
            <button class="modal-close" onclick="closeModal('modalImportar')"><i class="fas fa-times"></i></button>
          </div>
          <div id="impCuerpo"></div>
        </div>
      </div>`);
  }
  IMPORT.filas = []; IMPORT.validadas = [];
  pintarImportPaso1();
  openModal('modalImportar');
}

function pintarImportPaso1() {
  $('#impCuerpo').innerHTML = `
    <p class="modal-texto">
      Sube tu Excel tal cual (.xlsx) o un CSV. Una fila por póliza; si un
      cliente tiene varias, se repite su nombre.
    </p>

    <label class="imp-soltar" for="impArchivo">
      <i class="fas fa-file-excel"></i>
      <span>Elige tu archivo (.xlsx o .csv)</span>
      <input type="file" id="impArchivo" accept=".xlsx,.xls,.csv,.txt" class="oculto">
    </label>

    <details class="imp-ayuda">
      <summary>¿Qué columnas necesita?</summary>
      <p class="modal-texto">Se reconocen solas por el título, con sus variantes
        habituales. Obligatorias en <b>negrita</b>:</p>
      <ul class="imp-lista">
        ${COLUMNAS_IMPORT.map((c) => `<li>${c.obligatoria ? `<b>${c.etiqueta}</b>` : c.etiqueta}</li>`).join('')}
      </ul>
      <p class="modal-texto">Las fechas pueden ir como <code>dd/mm/aaaa</code> o
        <code>aaaa-mm-dd</code>. El ramo se reconoce por nombre común
        («GMM», «Automóvil», «Daños»…).</p>
    </details>

    <div id="impAviso"></div>`;

  // La codificación (UTF-8 o la de Excel en Windows) la resuelve
  // `leerTabla`: leída a la fuerza como UTF-8, los acentos entraban rotos.
  engancharArchivo($('#impCuerpo .imp-soltar'), $('#impArchivo'), (f) =>
    leerTabla(f).then(procesarFilasCartera).catch((e) => avisoLectura($('#impAviso'), e)));
}

async function procesarFilasCartera(filas) {
  // «Tal cual»: si arriba viene un título o la fecha, la cabecera es la
  // primera fila con las columnas obligatorias, como en el reporte de recibos.
  const i = buscarCabecera(filas, COLUMNAS_IMPORT, SINONIMOS);
  if (filas.length < i + 2) {
    $('#impAviso').innerHTML = '<p class="imp-error">El archivo no tiene filas de datos.</p>';
    return;
  }
  IMPORT.inicio = i;
  IMPORT.cabeceras = filas[i];
  IMPORT.filas = filas.slice(i + 1);
  IMPORT.mapa = adivinarMapeo(IMPORT.cabeceras);
  // El Director necesita su equipo para poder elegir a quién asignarle la
  // cartera. Si entró directo a Cartera sin pasar por Equipo, todavía no está.
  if ($('#pdMain') && !EQUIPO.cargado) await cargarEquipo();
  pintarImportPaso2();
}

function pintarImportPaso2() {
  const faltantes = COLUMNAS_IMPORT.filter((c) => c.obligatoria && IMPORT.mapa[c.clave] === undefined);
  const opciones = (sel) => `<option value="">— sin asignar —</option>` +
    IMPORT.cabeceras.map((h, i) =>
      `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(h || `columna ${i + 1}`)}</option>`).join('');

  // El Director elige a quién se le carga; el agente solo puede a sí mismo.
  //
  // La lista sale de `v_resumen_agente` y no de `AGENTES`: la vista pública no
  // expone `usuario_id` —a propósito, es pública— y es justo la columna que
  // llevan `clientes.agente_id` y `polizas.agente_id`. Filtrando `AGENTES` por
  // ese campo el selector salía vacío y no se podía importar nada.
  const soyDirector = !!$('#pdMain');
  const equipo = EQUIPO.filas.filter((f) => f.usuario_id);
  const selectorAgente = !soyDirector ? '' : (equipo.length ? `
    <div class="imp-campo">
      <label for="impAgente"><b>¿De quién es esta cartera?</b></label>
      <select id="impAgente">
        ${equipo.map((f) => `<option value="${esc(f.usuario_id)}">${esc(f.agente_nombre)}</option>`).join('')}
      </select>
      <p class="modal-texto imp-nota">Todas las pólizas del archivo se le asignan a esta persona.</p>
    </div>`
    : '<p class="imp-error">No se pudo cargar tu equipo. Recarga la página e intenta de nuevo.</p>');

  $('#impCuerpo').innerHTML = `
    <p class="modal-texto">
      <b>${IMPORT.filas.length}</b> filas leídas. Revisa que cada dato apunte a
      la columna correcta y corrige lo que haga falta.
    </p>
    ${selectorAgente}
    ${faltantes.length ? `<p class="imp-error">
      Falta asignar: ${faltantes.map((c) => c.etiqueta).join(', ')}.</p>` : ''}

    <div class="imp-mapeo">
      ${COLUMNAS_IMPORT.map((c) => `
        <div class="imp-campo">
          <label for="map_${c.clave}">${c.obligatoria ? `<b>${c.etiqueta}</b>` : c.etiqueta}</label>
          <select id="map_${c.clave}" data-clave="${c.clave}">${opciones(IMPORT.mapa[c.clave])}</select>
        </div>`).join('')}
    </div>

    <div class="modal-acciones">
      <button class="btn btn-ghost btn-sm" onclick="pintarImportPaso1()">Atrás</button>
      <button class="btn btn-acento btn-sm" id="impRevisar">Revisar los datos</button>
    </div>`;

  $$('#impCuerpo select[data-clave]').forEach((s) => s.addEventListener('change', () => {
    const v = s.value;
    if (v === '') delete IMPORT.mapa[s.dataset.clave];
    else IMPORT.mapa[s.dataset.clave] = Number(v);
  }));

  $('#impRevisar').addEventListener('click', () => {
    const falta = COLUMNAS_IMPORT.filter((c) => c.obligatoria && IMPORT.mapa[c.clave] === undefined);
    if (falta.length) { pintarImportPaso2(); return; }
    IMPORT.agenteId = soyDirector ? $('#impAgente').value : MI_USUARIO_ID;
    // `.n` es la fila de la hoja (sinVacias). La cuenta es por si no viene.
    IMPORT.validadas = IMPORT.filas.map((f, i) => validarFila(f, IMPORT.mapa, f.n || IMPORT.inicio + i + 2));
    pintarImportPaso3();
  });
}

function pintarImportPaso3() {
  const buenas = IMPORT.validadas.filter((v) => v.ok);
  const malas  = IMPORT.validadas.filter((v) => !v.ok);
  const prima  = buenas.reduce((s, v) => s + v.datos.poliza.prima_anual, 0);
  const clientes = new Set(buenas.map((v) => normaliza(v.datos.cliente.nombre))).size;

  $('#impCuerpo').innerHTML = `
    <div class="imp-resumen">
      <div><b>${buenas.length}</b><span>pólizas listas</span></div>
      <div><b>${clientes}</b><span>clientes</span></div>
      <div><b>${money(prima)}</b><span>prima anual</span></div>
      <div class="${malas.length ? 'imp-malas' : ''}"><b>${malas.length}</b><span>con problemas</span></div>
    </div>

    ${malas.length ? `
      <details class="imp-ayuda" open>
        <summary>${malas.length} fila(s) que se van a omitir</summary>
        <ul class="imp-lista imp-errores">
          ${malas.slice(0, 30).map((m) => `<li><b>Fila ${m.fila}:</b> ${esc(m.errores.join('; '))}</li>`).join('')}
          ${malas.length > 30 ? `<li>…y ${malas.length - 30} más</li>` : ''}
        </ul>
        <p class="modal-texto">Corrígelas en tu Excel y vuelve a subirlo; las
          que ya entraron no se duplican, porque el número de póliza es único
          por aseguradora.</p>
      </details>` : ''}

    ${buenas.length ? `
      <p class="modal-texto">Primeras filas, como quedarían guardadas:</p>
      <div class="admin-table-wrap imp-previa">
        <table class="admin-table">
          <thead><tr><th>Cliente</th><th>Ramo</th><th>Póliza</th><th>Prima</th><th>Vence</th></tr></thead>
          <tbody>${buenas.slice(0, 5).map((v) => `<tr>
            <td>${esc(v.datos.cliente.nombre)}</td>
            <td>${esc((RAMOS[v.datos.poliza.ramo] || {}).label || v.datos.poliza.ramo)}</td>
            <td class="col-num">${esc(v.datos.poliza.numero_poliza)}</td>
            <td class="col-num">${money(v.datos.poliza.prima_anual)}</td>
            <td>${fechaCorta(v.datos.poliza.fecha_vencimiento)}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>` : '<p class="imp-error">No hay ninguna fila válida para importar.</p>'}

    <div class="modal-acciones">
      <button class="btn btn-ghost btn-sm" onclick="pintarImportPaso2()">Atrás</button>
      <button class="btn btn-acento btn-sm" id="impGuardar" ${buenas.length ? '' : 'disabled'}>
        <i class="fas fa-cloud-arrow-up"></i> Importar ${buenas.length} póliza(s)
      </button>
    </div>
    <div id="impProgreso"></div>`;

  const btn = $('#impGuardar');
  if (btn) btn.addEventListener('click', () => guardarImportacion(buenas));
}

async function guardarImportacion(buenas) {
  const btn = $('#impGuardar');
  const prog = $('#impProgreso');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Importando…';

  if (!window.sbClient) { prog.innerHTML = '<p class="imp-error">Sin conexión a la base.</p>'; return; }
  if (!IMPORT.agenteId) {
    prog.innerHTML = '<p class="imp-error">No se pudo determinar de quién es la cartera.</p>';
    btn.disabled = false; return;
  }

  try {
    // Un cliente puede traer varias pólizas: se agrupa por nombre para no
    // crear cuatro «Juan Pérez» distintos con una póliza cada uno.
    const porCliente = new Map();
    buenas.forEach((v) => {
      const k = normaliza(v.datos.cliente.nombre);
      if (!porCliente.has(k)) porCliente.set(k, { cliente: v.datos.cliente, polizas: [] });
      porCliente.get(k).polizas.push(v.datos.poliza);
    });

    // Reusar los clientes que ya existen con ese nombre, en vez de duplicarlos.
    const { data: yaHay, error: eLee } = await sbClient
      .from('clientes').select('id, nombre').eq('agente_id', IMPORT.agenteId);
    if (eLee) throw eLee;
    const existentes = new Map((yaHay || []).map((c) => [normaliza(c.nombre), c.id]));

    const nuevos = [...porCliente.entries()].filter(([k]) => !existentes.has(k));
    if (nuevos.length) {
      const { data, error } = await sbClient.from('clientes')
        .insert(nuevos.map(([, g]) => ({ ...g.cliente, agente_id: IMPORT.agenteId })))
        .select('id, nombre');
      if (error) throw error;
      (data || []).forEach((c) => existentes.set(normaliza(c.nombre), c.id));
    }

    const polizas = [];
    porCliente.forEach((g, k) => g.polizas.forEach((p) =>
      polizas.push({ ...p, cliente_id: existentes.get(k), agente_id: IMPORT.agenteId })));

    // `upsert` sobre (aseguradora, numero_poliza), que es único: reimportar el
    // mismo archivo actualiza en vez de reventar con un error de duplicado.
    const { error: ePol } = await sbClient.from('polizas')
      .upsert(polizas, { onConflict: 'aseguradora,numero_poliza' });
    if (ePol) throw ePol;

    // Con pólizas nuevas el motor de reglas tiene material que analizar.
    // Se pasa el agente explícitamente: `generar_mis_oportunidades()` genera
    // para quien llama, y cuando el Director importa la cartera de alguien de
    // su equipo, quien llama no es el dueño de esas pólizas.
    let oportunidades = 0;
    try {
      const { data, error } = await sbClient.rpc('generar_oportunidades_de', { p_agente: IMPORT.agenteId });
      if (error) throw error;
      oportunidades = Number(data) || 0;
    } catch (e) { console.warn('No se generaron oportunidades:', e.message); }

    prog.innerHTML = `<p class="imp-ok">
      <i class="fas fa-circle-check"></i>
      Listo: ${polizas.length} póliza(s) de ${porCliente.size} cliente(s).
      ${oportunidades ? `Se detectaron ${oportunidades} oportunidad(es).` : ''}
    </p>`;
    btn.innerHTML = 'Importado';

    await cargarCartera();
    setTimeout(() => { closeModal('modalImportar'); recargarSeccionCartera(); }, 1600);
  } catch (e) {
    console.error(e);
    prog.innerHTML = `<p class="imp-error">No se pudo importar: ${esc(e.message || 'error desconocido')}</p>`;
    btn.disabled = false;
    btn.innerHTML = 'Reintentar';
  }
}

/* Repinta la sección de cartera del panel en el que estemos. */
function recargarSeccionCartera() {
  const pd = $('#pdMain'), pa = $('#paMain');
  if (pd && $('.tab-btn[data-tab="polizas"]')) { pd.innerHTML = seccionCartera(true);  activarTabsCartera(); }
  else if (pa && $('.tab-btn[data-tab="polizas"]')) { pa.innerHTML = seccionCartera(false); activarTabsCartera(); }
}

/* Entrar a Cartera: la primera vez se lee de la base, y mientras tanto la
   sección ya está pintada con su estado de carga. Después se sirve de memoria,
   para que cambiar de sección y volver sea instantáneo como en Ingresos. */
function entrarACartera(repintar) {
  if (CARTERA.cargado) { activarTabsCartera(); return; }
  cargarCartera().then(() => { repintar(); activarTabsCartera(); });
}

/* ── El reporte «Pólizas pendientes» de GNP (23-dic-2026) ─────────────────────
   El portal de la aseguradora no tiene API, y entrar con la contraseña de cada
   agente lo prohíben las condiciones de uso del propio portal. Lo que sí se
   puede: el agente baja el reporte —un minuto— y lo sube aquí. Trae una fila
   por recibo SIN PAGAR, de todos los ramos y conductos, incluidos los que aún
   no vencen. De ahí sale:

   · Lo pagado. Un recibo ya vencido que no viene en el reporte se pagó, y se
     marca solo: es lo que antes se hacía a mano con «Ya pagó».
   · Lo pendiente. Uno que sí viene se debe, aunque esté marcado como pagado,
     salvo que la marca sea posterior al reporte.
   · Quién cobra. El conducto «Banco» es cargo automático; «Intermediario»,
     el agente. Si un cargo automático no pasó, la póliza se queda a la vista
     en Cobranza hasta que se pague: esconderla ahí sería lo peor.
   · La forma de pago real, por el largo del periodo de cada recibo. Una póliza
     importada sin forma de pago se toma como anual y nunca tendría recibos.
   · Monto, folio y estatus de cada recibo (db/16_recibos_reporte.sql), para
     Cobranza y el mensaje de cobro. Solo lo que cambió, y un reporte más
     viejo no pisa lo que guardó uno más nuevo.

   Las fechas de los recibos se siguen calculando (sección de cobranza): cada
   fila se empata con el recibo calculado más cercano a su «Periodo desde».
   Antes de guardar se enseña todo lo que va a cambiar.

   Nombres de columna, conductos y estatus son los del portal de GNP. [VAXTI] */
const COLUMNAS_REPORTE = [
  { clave: 'numero',   etiqueta: 'No. de póliza',          obligatoria: true  },
  { clave: 'desde',    etiqueta: 'Periodo desde',          obligatoria: true  },
  { clave: 'hasta',    etiqueta: 'Periodo hasta',          obligatoria: false },
  { clave: 'folio',    etiqueta: 'No. de recibo / folio',  obligatoria: false },
  { clave: 'estatus',  etiqueta: 'Estatus del recibo',     obligatoria: false },
  { clave: 'monto',    etiqueta: 'Monto',                  obligatoria: false },
  { clave: 'conducto', etiqueta: 'Conducto',               obligatoria: false },
  { clave: 'cliente',  etiqueta: 'Cliente',                obligatoria: false },
  { clave: 'ramo',     etiqueta: 'Ramo',                   obligatoria: false },
];
const SINONIMOS_REPORTE = {
  numero:   ['no. de poliza', 'no de poliza', 'numero de poliza', 'num. poliza', 'poliza'],
  desde:    ['periodo desde', 'vigencia desde', 'fecha desde', 'desde'],
  hasta:    ['periodo hasta', 'vigencia hasta', 'fecha hasta', 'hasta'],
  folio:    ['no. de recibo/ folio', 'no. de recibo/folio', 'no. de recibo', 'numero de recibo', 'folio', 'recibo'],
  estatus:  ['estatus del recibo', 'estatus', 'estado', 'situacion'],
  monto:    ['monto', 'importe', 'prima total', 'total'],
  conducto: ['conducto', 'conducto de cobro', 'forma de cobro', 'medio de pago'],
  cliente:  ['nombre de cliente', 'cliente', 'contratante', 'asegurado'],
  ramo:     ['ramo', 'linea de negocio', 'producto'],
};
// Días tras la fecha del recibo en que un cargo automático pendiente deja de
// estar «en proceso» y pasa a «no pasó». Es una estimación, no un plazo de
// la aseguradora; un estatus de rechazo cuenta desde el primer día.
const DIAS_CARGO = 5;

const REPORTE = { cabeceras: [], filas: [], inicio: 0, mapa: {}, corte: '', corteMs: 0, analisis: null };

// El número de póliza sin guiones, espacios ni ceros a la izquierda: el
// reporte lo trae como «000000123456789» y la cartera, como venga.
const clavePoliza = (n) => String(n || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+(?=\d)/, '');

const sumarDias = (iso, n) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return fechaISO(new Date(y, m - 1, d + n));
};
const diasEntre = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);

/* El estatus del reporte, en cuatro. Lo cancelado no se cobra ni se da por
   pagado. Lo rechazado es un cargo que el banco no pasó. Lo pagado no debería
   venir en un reporte de pendientes, pero si viene se respeta, y sin
   confundir «No pagado» con «Pagado». Todo lo demás —«Pendiente», «Pendiente
   exigible»— es por cobrar. */
function estadoEnReporte(txt) {
  const s = normaliza(txt);
  if (/cancel/.test(s)) return 'cancelado';
  if (/rechaz/.test(s)) return 'rechazado';
  if (/pagad|aplicad|cobrad|liquidad/.test(s) && !/\b(no|sin|por)\b/.test(s)) return 'pagado';
  return 'pendiente';
}

// Quién cobra, según el conducto. Lo que no se reconoce no cambia nada.
function cargoAutomaticoDe(txt) {
  const s = normaliza(txt);
  if (!s) return null;
  if (/intermediario|agente|ventanilla|efectivo|referenci|deposito|transferencia|caja/.test(s)) return false;
  if (/banco|bancari|tarjeta|domicili|cargo|clabe|cuenta|nomina|automatic/.test(s)) return true;
  return null;
}

/* El monto de una celda del reporte: «$9,781.37 MXN» → 9781.37. La primera
   cifra que aparezca, sin las comas de miles; las letras no cuentan (con el
   `aNumero` de la cartera, «$1,234.00 M.N.» daba «1234.00..», que no es un
   número). Un signo de menos o un paréntesis antes de la cifra la hacen
   negativa. */
function montoDe(txt) {
  const s = String(txt ?? '').replace(/,/g, '');
  const m = s.match(/\d+(\.\d+)?/);
  if (!m) return null;
  return /[-(]/.test(s.slice(0, m.index)) ? -Number(m[0]) : Number(m[0]);
}

/* La moneda del monto, por lo que trae escrito. Sin letras, en pesos: así
   llega una celda de número. Una que no se reconoce devuelve null y el monto
   no se guarda: un recibo en dólares no puede salir en el mensaje al cliente
   como si fuera en pesos. */
function monedaDe(txt) {
  const letras = normaliza(txt).replace(/[^a-z]+/g, ' ').trim();
  if (!letras) return 'MXN';
  if (/\b(usd|us|dls|dlls|dll|dolar|dolares)\b/.test(letras)) return 'USD';
  if (/\budis?\b/.test(letras)) return 'UDI';
  if (/\b(mxn|mxp|mn|m n|pesos?)\b/.test(letras)) return 'MXN';
  return null;
}

/* Lo que se guarda de una fila del reporte (db/16_recibos_reporte.sql). El
   monto, solo con su moneda y si es positivo: uno negativo es una
   devolución, no un recibo por cobrar. Sin nada que guardar, null. */
function datoDeFila(f) {
  const monto = f.monto !== null && f.monto > 0 && f.moneda ? Math.round(f.monto * 100) / 100 : null;
  const d = { folio: f.folio || '', estatus: f.estatus || '', monto, moneda: monto === null ? null : f.moneda };
  return d.folio || d.estatus || d.monto !== null ? d : null;
}
const mismoDato = (a, b) => a.folio === b.folio && a.estatus === b.estatus && a.moneda === b.moneda
  && (a.monto === null || b.monto === null ? a.monto === b.monto
    : Math.round(a.monto * 100) === Math.round(b.monto * 100));

// Qué se guarda de los recibos, dicho con lo que de verdad trae el reporte:
// «el monto y el folio», «el monto»… Sin columna de folio no se promete folio.
function queDatosReporte(datos) {
  const monto = datos.some((d) => d.monto !== null);
  const folio = datos.some((d) => d.folio);
  return { monto, folio, plural: monto && folio,
    texto: [monto && 'el monto', folio && 'el folio'].filter(Boolean).join(' y ') || 'el estatus' };
}

// La forma de pago, por los días que cubre el recibo.
function formaPagoDePeriodo(desde, hasta) {
  if (!desde || !hasta) return null;
  const dias = diasEntre(desde, hasta);
  if (dias >= 27 && dias <= 32) return 'mensual';
  if (dias >= 88 && dias <= 93) return 'trimestral';
  if (dias >= 179 && dias <= 185) return 'semestral';
  if (dias >= 364 && dias <= 367) return 'anual';
  return null;
}

// El recibo calculado de una fila: el más cercano a su «Periodo desde», con
// hasta 15 días de diferencia. Los días 29 a 31 no caen igual en todos los
// meses, y la aseguradora puede recortarlos distinto que aquí.
function reciboDeFila(p, desde) {
  return recibosDe(p, sumarDias(desde, -15), sumarDias(desde, 15))
    .sort((a, b) => Math.abs(diasEntre(a.fecha, desde)) - Math.abs(diasEntre(b.fecha, desde)))[0] || null;
}

function motivoSinRecibo(p, f) {
  if (!VIVA(p)) {
    return `en la cartera está como «${(ESTATUS_POLIZA[p.estatus] || {}).txt || p.estatus}»: `
      + 'vuelve a importarla para ponerla al día';
  }
  if (!p.forma_pago) return 'en la cartera no tiene forma de pago, y el periodo del recibo no dice cuál es';
  if (!MESES_RECIBO[p.forma_pago]) return 'se paga en un solo recibo al año, que no sale en Cobranza';
  if (f.desde >= sumarDias(p.fecha_vencimiento, -15)) {
    return `es de la vigencia siguiente (la registrada vence el ${fechaCorta(p.fecha_vencimiento)}): `
      + 'vuelve a importar la cartera';
  }
  if (p.fecha_inicio && f.desde < String(p.fecha_inicio).slice(0, 10)) return 'es de antes de la vigencia registrada';
  return `no cuadra con las fechas de la póliza (vence el ${fechaCorta(p.fecha_vencimiento)})`;
}

function leerFilaReporte(celdas, mapa, nFila) {
  const v = (k) => (mapa[k] === undefined ? '' : String(celdas[mapa[k]] ?? '').trim());
  const numero = v('numero');
  const desde = aFechaISO(v('desde'));
  const errores = [];
  if (!numero) errores.push('sin número de póliza');
  if (!desde) errores.push(`«Periodo desde» no es una fecha: «${v('desde') || 'vacío'}»`);
  return { fila: nFila, ok: !errores.length, errores, numero, desde, hasta: aFechaISO(v('hasta')),
    // Con el mismo tope que la base (db/16): más que eso no es un folio ni un
    // estatus, es basura del archivo.
    folio: v('folio').slice(0, 60), estatus: v('estatus').slice(0, 80),
    monto: montoDe(v('monto')), moneda: monedaDe(v('monto')), montoTexto: v('monto'),
    conducto: v('conducto'), cliente: v('cliente'), ramo: v('ramo') };
}

/* Lo que el reporte cambia en la cartera, sin tocar nada todavía. `corte` es
   la fecha del reporte: un recibo que vence después no se da por pagado
   aunque no venga, porque el reporte no podía saberlo. */
function analizarReporte(filas, corte, corteMs) {
  const res = { leidas: filas.filter((f) => f.ok), malas: filas.filter((f) => !f.ok),
    fuera: [], sinRecibo: [], pendientes: [], fallidos: [], cancelados: [],
    pagar: [], despagar: [], recientes: [], cambios: [], datos: [],
    conductosRaros: new Set(), agentes: new Map() };

  const porClave = new Map();
  CARTERA.polizas.forEach((p) => {
    const k = clavePoliza(p.numero_poliza);
    if (k) porClave.set(k, [...(porClave.get(k) || []), p]);
  });
  const dePoliza = new Map();                    // id → { p, filas }
  res.leidas.forEach((f) => {
    const cands = porClave.get(clavePoliza(f.numero));
    if (!cands) { res.fuera.push(f); return; }
    // Si el número se repite entre aseguradoras, la de GNP. [VAXTI]
    const p = cands.find((x) => /gnp|grupo nacional/i.test(x.aseguradora || '')) || cands[0];
    if (!dePoliza.has(p.id)) dePoliza.set(p.id, { p, filas: [] });
    dePoliza.get(p.id).filas.push(f);
  });

  const porCobrar = new Set();                   // claves de recibo que el reporte trae pendientes
  const cancelados = new Set();                  // ni pagados ni por cobrar: no se tocan
  const conForma = new Map();                    // id → la póliza con la forma de pago del reporte
  const filaDeRecibo = new Map();                // clave de recibo → la fila que da su monto y folio
  dePoliza.forEach(({ p, filas: fs }) => {
    res.agentes.set(p.agente_id, p.agente_nombre || '');
    // La forma de pago se corrige si todas las filas con periodo dicen lo
    // mismo y la cartera dice otra cosa.
    const formas = new Set(fs.map((f) => formaPagoDePeriodo(f.desde, f.hasta)).filter(Boolean));
    const forma = formas.size === 1 ? [...formas][0] : null;
    const q = forma && forma !== p.forma_pago ? { ...p, forma_pago: forma } : p;
    conForma.set(p.id, q);

    fs.forEach((f) => {
      f.poliza = p;
      f.estado = estadoEnReporte(f.estatus);
      f.recibo = reciboDeFila(q, f.desde);
      if (!f.recibo) { f.motivo = motivoSinRecibo(q, f); res.sinRecibo.push(f); return; }
      const k = claveRecibo(p.id, f.recibo.fecha);
      // Si dos filas caen en el mismo recibo —un endoso a media vigencia, por
      // ejemplo—, el monto y el folio son los de la más cercana a su fecha: la
      // del recibo de siempre empieza justo ese día.
      const otra = filaDeRecibo.get(k);
      if (!otra || Math.abs(diasEntre(f.recibo.fecha, f.desde)) < Math.abs(diasEntre(otra.recibo.fecha, otra.desde))) {
        filaDeRecibo.set(k, f);
      }
      if (f.estado === 'cancelado') { cancelados.add(k); res.cancelados.push(f); return; }
      // Uno que el reporte da por pagado se queda fuera de `porCobrar`, y si
      // ya venció se marca abajo con los demás pagados.
      if (f.estado === 'pagado' || porCobrar.has(k)) return;
      porCobrar.add(k);
      res.pendientes.push(f);
    });

    // Quién cobra: el conducto del recibo más reciente que lo diga.
    fs.forEach((f) => { if (f.conducto && cargoAutomaticoDe(f.conducto) === null) res.conductosRaros.add(f.conducto); });
    const ultimo = fs.filter((f) => cargoAutomaticoDe(f.conducto) !== null)
      .sort((a, b) => b.desde.localeCompare(a.desde))[0];
    const automatico = ultimo ? cargoAutomaticoDe(ultimo.conducto) : null;
    const fallidos = !automatico ? [] : res.pendientes.filter((f) => f.poliza === p
      && (f.estado === 'rechazado' || f.recibo.fecha <= sumarDias(corte, -DIAS_CARGO)));
    res.fallidos.push(...fallidos);
    const cargo = automatico === null ? !!p.cobro_automatico : automatico && !fallidos.length;
    if (cargo !== !!p.cobro_automatico || q !== p) {
      res.cambios.push({ p, forma_pago: q.forma_pago, cobro_automatico: cargo, fallo: fallidos.length > 0 });
    }
  });

  // Lo vencido que no viene en el reporte, se pagó. Solo de los agentes con
  // algo en el reporte: si de uno no viene nada, puede tenerlo todo pagado o
  // ser un reporte que no es suyo, y eso no se adivina.
  const desde = diasDesde(-DIAS_GRACIA);
  CARTERA.polizas.filter((p) => res.agentes.has(p.agente_id)).forEach((p) => {
    recibosDe(conForma.get(p.id) || p, desde, corte).forEach((r) => {
      const k = claveRecibo(p.id, r.fecha);
      if (!porCobrar.has(k) && !cancelados.has(k) && !CARTERA.pagados.has(k)) res.pagar.push(r);
    });
  });

  // Lo que el reporte trae pendiente y aquí está como pagado vuelve a la
  // lista, salvo que se haya marcado después de bajar el reporte.
  res.pendientes.forEach((f) => {
    const k = claveRecibo(f.poliza.id, f.recibo.fecha);
    if (!CARTERA.pagados.has(k)) return;
    ((CARTERA.pagadosEn.get(k) || 0) > corteMs ? res.recientes : res.despagar).push(f);
  });

  // Monto, folio y estatus, para Cobranza y el mensaje de cobro: solo lo que
  // cambió, y nunca encima de lo que guardó un reporte más nuevo. Sin la
  // tabla (db/16) no hay dónde guardarlos y no cuentan como cambio.
  if (CARTERA.datosOk) {
    filaDeRecibo.forEach((f, k) => {
      const nuevo = datoDeFila(f);
      const guardado = CARTERA.datos.get(k);
      if (!nuevo || (guardado && (guardado.fechaReporte > corteMs || mismoDato(guardado, nuevo)))) return;
      res.datos.push({ ...nuevo, poliza: f.poliza, fecha: f.recibo.fecha });
    });
  }

  const porFecha = (a, b) => (a.fecha || a.recibo.fecha).localeCompare(b.fecha || b.recibo.fecha);
  [res.pendientes, res.fallidos, res.despagar, res.recientes, res.cancelados, res.pagar, res.datos]
    .forEach((l) => l.sort(porFecha));
  return res;
}

function abrirReporteGNP() {
  if (!$('#modalReporte')) {
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal-overlay" id="modalReporte">
        <div class="modal modal-ancho">
          <div class="modal-header">
            <h3 class="modal-title">Reporte de pólizas pendientes</h3>
            <button class="modal-close" onclick="closeModal('modalReporte')" aria-label="Cerrar">
              <i class="fas fa-times"></i></button>
          </div>
          <div id="repCuerpo"></div>
        </div>
      </div>`);
  }
  pintarReportePaso1();
  openModal('modalReporte');
}

function pintarReportePaso1() {
  const cobra = $('#pdMain') ? 'el agente' : 'tú';
  $('#repCuerpo').innerHTML = `
    <p class="modal-texto">En el portal de intermediarios de GNP abre <b>Pólizas pendientes</b>,
      descarga el reporte y súbelo aquí tal cual. Tu usuario y tu contraseña de GNP no se piden
      ni se guardan.</p>

    <label class="imp-soltar" for="repArchivo">
      <i class="fas fa-file-excel"></i>
      <span>Elige el reporte (.xlsx)</span>
      <input type="file" id="repArchivo" accept=".xlsx,.xls,.csv,.txt,.htm,.html" class="oculto">
    </label>

    <details class="imp-ayuda">
      <summary>¿Qué se hace con el reporte?</summary>
      <ul class="imp-lista">
        <li>Un recibo que ya venció y no viene en el reporte, se pagó: se marca solo.</li>
        <li>Uno que sí viene se debe, aunque esté marcado como pagado.</li>
        <li>El conducto dice quién cobra: «Banco» es cargo automático; «Intermediario», ${cobra}.</li>
        <li>El periodo de cada recibo corrige la forma de pago si en la cartera está distinta.</li>
        <li>El monto y el folio de cada recibo se guardan: salen en Cobranza, y el monto, en el
          mensaje de cobro.</li>
      </ul>
      <p class="modal-texto">Antes de guardar nada, te enseña qué va a cambiar.</p>
    </details>

    <div id="repAviso"></div>`;
  engancharArchivo($('#repCuerpo .imp-soltar'), $('#repArchivo'), procesarReporte);
}

async function procesarReporte(archivo) {
  const aviso = $('#repAviso');
  aviso.innerHTML = '<p class="modal-texto"><i class="fas fa-spinner fa-spin"></i> Leyendo el reporte…</p>';
  let filas;
  try { filas = await leerTabla(archivo); }
  catch (e) { avisoLectura(aviso, e); return; }
  const i = buscarCabecera(filas, COLUMNAS_REPORTE, SINONIMOS_REPORTE);
  // Sin filas no se marca nada como pagado: sin ninguna póliza no se sabe de
  // quién es el reporte, y un archivo vacío por error lo daría todo por pagado.
  if (filas.length < i + 2) {
    aviso.innerHTML = `<p class="imp-error">El archivo no trae ningún recibo. Sin pólizas no se puede
      saber de quién es, así que no se marca nada como pagado.</p>`;
    return;
  }
  REPORTE.inicio = i;
  REPORTE.cabeceras = filas[i];
  REPORTE.filas = filas.slice(i + 1);
  REPORTE.mapa = adivinarMapeo(REPORTE.cabeceras, COLUMNAS_REPORTE, SINONIMOS_REPORTE);
  // La fecha del reporte es la del archivo: al descargarlo, el navegador le
  // pone la hora de la descarga. Nunca después de ahora.
  REPORTE.corteMs = Math.min(archivo.lastModified || Date.now(), Date.now());
  REPORTE.corte = fechaISO(new Date(REPORTE.corteMs));
  const faltan = COLUMNAS_REPORTE.some((c) => c.obligatoria && REPORTE.mapa[c.clave] === undefined);
  if (faltan) pintarReporteColumnas(); else pintarReporteResumen();
}

function pintarReporteColumnas() {
  const faltan = COLUMNAS_REPORTE.filter((c) => c.obligatoria && REPORTE.mapa[c.clave] === undefined);
  const opciones = (sel) => '<option value="">— sin asignar —</option>' + REPORTE.cabeceras.map((h, i) =>
    `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(h || `columna ${i + 1}`)}</option>`).join('');
  $('#repCuerpo').innerHTML = `
    <p class="modal-texto">${faltan.length
      ? `No encontré ${faltan.map((c) => `«${c.etiqueta}»`).join(' ni ')} en el reporte. ` : ''}
      Indica en qué columna viene cada dato.</p>
    <div class="imp-mapeo">${COLUMNAS_REPORTE.map((c) => `
      <div class="imp-campo">
        <label for="rmap_${c.clave}">${c.obligatoria ? `<b>${c.etiqueta}</b>` : c.etiqueta}</label>
        <select id="rmap_${c.clave}" data-clave="${c.clave}">${opciones(REPORTE.mapa[c.clave])}</select>
      </div>`).join('')}
    </div>
    <div class="modal-acciones">
      <button class="btn btn-ghost btn-sm" type="button" onclick="pintarReportePaso1()">Otro archivo</button>
      <button class="btn btn-acento btn-sm" type="button" id="repSeguir">Ver qué cambia</button>
    </div>`;
  $$('#repCuerpo select[data-clave]').forEach((s) => s.addEventListener('change', () => {
    if (s.value === '') delete REPORTE.mapa[s.dataset.clave];
    else REPORTE.mapa[s.dataset.clave] = Number(s.value);
  }));
  $('#repSeguir').addEventListener('click', () => {
    if (COLUMNAS_REPORTE.some((c) => c.obligatoria && REPORTE.mapa[c.clave] === undefined)) pintarReporteColumnas();
    else pintarReporteResumen();
  });
}

function pintarReporteResumen() {
  // `.n` es la fila de la hoja (sinVacias). La cuenta es por si no viene.
  const filas = REPORTE.filas.map((c, j) => leerFilaReporte(c, REPORTE.mapa, c.n || REPORTE.inicio + j + 2));
  const a = REPORTE.analisis = analizarReporte(filas, REPORTE.corte, REPORTE.corteMs);
  const conAgente = !!$('#pdMain');
  const quien = (p) => `<b>${esc(p.cliente_nombre)}</b>${conAgente && p.agente_nombre ? ` · ${esc(p.agente_nombre)}` : ''}`
    + ` · póliza ${esc(p.numero_poliza)}`;
  // El monto como se guardará; si la moneda no se reconoce, tal cual viene.
  const detalle = (f) => [f.folio && `folio ${esc(f.folio)}`,
    f.monto !== null && (f.moneda ? montoRecibo(f.monto, f.moneda) : esc(f.montoTexto)),
    f.estatus && esc(f.estatus)].filter(Boolean).join(' · ');
  const itemFila = (f) => `<li>${fechaCorta(f.recibo.fecha)} · ${quien(f.poliza)}`
    + `${detalle(f) ? `<span class="rep-detalle">${detalle(f)}</span>` : ''}</li>`;
  const seccion = (lista, titulo, { abierta = false, nota = '', clase = '', item = itemFila } = {}) => (lista.length ? `
    <details class="imp-ayuda rep-seccion ${clase}" ${abierta ? 'open' : ''}>
      <summary>${titulo} (${lista.length})</summary>
      ${nota ? `<p class="rep-nota">${nota}</p>` : ''}
      <ul class="imp-lista rep-lista">${lista.slice(0, 50).map(item).join('')}
        ${lista.length > 50 ? `<li>…y ${lista.length - 50} más</li>` : ''}</ul>
    </details>` : '');

  // Las pólizas que no están en la cartera, una vez cada una aunque traigan
  // varios recibos.
  const fuera = [...new Map(a.fuera.map((f) => [clavePoliza(f.numero), f])).values()];
  const cambioTxt = (c) => [
    c.forma_pago !== c.p.forma_pago && `forma de pago: ${esc(c.p.forma_pago || 'sin dato')} → ${esc(c.forma_pago)}`,
    c.cobro_automatico !== !!c.p.cobro_automatico && (c.cobro_automatico ? 'cargo automático: sí'
      : c.fallo ? 'el cargo automático no pasó: vuelve a Cobranza' : 'ya no es cargo automático: la cobra el agente'),
  ].filter(Boolean).join('; ');
  const total = a.pagar.length + a.despagar.length + a.cambios.length;
  const agentes = [...a.agentes.values()].filter(Boolean);
  const q = queDatosReporte(a.datos);
  const avisoDatos = a.datos.length
    ? `${q.plural ? 'Se guardan' : 'Se guarda'} ${q.texto} de ${a.datos.length === 1
        ? 'un recibo' : `${a.datos.length} recibos`}, para Cobranza${q.monto ? ' y el mensaje de cobro' : ''}.`
    // Sin la tabla (db/16 sin correr) los datos se ven aquí y se pierden: se dice.
    : !CARTERA.datosOk && window.sbClient && a.leidas.some((f) => f.recibo && datoDeFila(f))
    ? 'Los montos y folios todavía no se pueden guardar: falta un paso en la base de datos.'
    : '';
  const etiquetaDatos = [q.monto && 'montos', q.folio && 'folios'].filter(Boolean).join(' y ') || 'estatus';

  $('#repCuerpo').innerHTML = `
    <div class="imp-resumen">
      <div><b>${a.leidas.length}</b><span>${a.leidas.length === 1
        ? 'recibo pendiente en el reporte' : 'recibos pendientes en el reporte'}</span></div>
      <div><b>${a.leidas.length - a.fuera.length}</b><span>de pólizas de la cartera</span></div>
      <div><b>${a.pagar.length}</b><span>${a.pagar.length === 1
        ? 'se marca como pagado' : 'se marcan como pagados'}</span></div>
      <div class="${a.fallidos.length ? 'imp-malas' : ''}"><b>${a.fallidos.length}</b><span>${a.fallidos.length === 1
        ? 'cargo automático que no pasó' : 'cargos automáticos que no pasaron'}</span></div>
    </div>

    ${REPORTE.corte < hoyISO() ? `<p class="modal-texto rep-aviso"><i class="fas fa-circle-info"></i>
      El reporte es del ${fechaLarga(REPORTE.corte)}: lo que venció después no se da por pagado.</p>` : ''}
    ${conAgente && agentes.length ? `<p class="modal-texto rep-aviso"><i class="fas fa-circle-info"></i>
      Trae recibos de ${agentes.map(esc).join(', ')}. De los demás agentes no se toca nada.</p>` : ''}
    ${avisoDatos ? `<p class="modal-texto rep-aviso"><i class="fas fa-circle-info"></i> ${avisoDatos}</p>` : ''}

    ${seccion(a.fallidos, 'Cargos automáticos que no pasaron', { abierta: true, clase: 'rep-alerta',
      nota: 'Hasta que se paguen, estas pólizas salen en Cobranza como si no tuvieran cargo automático.' })}
    ${seccion(a.pagar, 'Se marcan como pagados', { abierta: a.pagar.length <= 10,
      nota: 'Ya vencieron y no vienen en el reporte.',
      item: (r) => `<li>${fechaCorta(r.fecha)} · ${quien(r.poliza)}<span class="rep-detalle">recibo ${r.numero} de ${r.de}</span></li>` })}
    ${seccion(a.despagar, 'Vuelven a la lista de cobranza', { abierta: true,
      nota: 'Estaban marcados como pagados, pero la aseguradora todavía no los registra.' })}
    ${seccion(a.cambios, 'Cambios en las pólizas', { abierta: true,
      item: (c) => `<li>${quien(c.p)}<span class="rep-detalle">${cambioTxt(c)}</span></li>` })}
    ${seccion(a.recientes, 'Se quedan como pagados', {
      nota: 'El reporte los trae pendientes, pero se marcaron como pagados después de descargarlo.' })}
    ${seccion(a.pendientes, 'Pendientes según el reporte')}
    ${seccion(fuera, 'No están en la cartera', {
      nota: 'Para que sus recibos salgan en Cobranza, agrégalas con «Importar de Excel».',
      item: (f) => `<li>póliza ${esc(f.numero)}${f.cliente ? ` · ${esc(f.cliente)}` : ''}${f.ramo ? ` · ${esc(f.ramo)}` : ''}</li>` })}
    ${seccion(a.sinRecibo, 'No se ubicó el recibo', {
      item: (f) => `<li>${fechaCorta(f.desde)} · ${quien(f.poliza)}<span class="rep-detalle">${esc(f.motivo)}</span></li>` })}
    ${seccion(a.cancelados, 'Cancelados', {
      nota: 'La aseguradora los trae como cancelados. No se dan por pagados: revisa si la póliza sigue vigente.' })}
    ${seccion(a.malas, 'Filas que no se pudieron leer', {
      item: (m) => `<li><b>Fila ${m.fila}:</b> ${esc(m.errores.join('; '))}</li>` })}
    ${a.conductosRaros.size ? `<p class="admin-nota"><i class="fas fa-circle-info"></i>
      Conductos que no reconocí, y que no cambian nada: ${[...a.conductosRaros].map((c) => `«${esc(c)}»`).join(', ')}.</p>` : ''}

    ${total || a.datos.length ? '' : !a.leidas.length
      ? `<p class="imp-error">No se pudo leer ninguna fila. Revisa en «Columnas» que «Periodo desde»
          apunte a la columna de la fecha.</p>`
      : a.fuera.length === a.leidas.length
      ? `<p class="imp-error">Ninguna póliza del reporte está en la cartera. Súbela primero con
          «Importar de Excel», en la pestaña Pólizas.</p>`
      : '<p class="imp-ok"><i class="fas fa-circle-check"></i> Todo está al día: no hay nada que cambiar.</p>'}
    <div class="modal-acciones">
      <button class="btn btn-ghost btn-sm" type="button" onclick="pintarReportePaso1()">Otro archivo</button>
      <button class="btn btn-ghost btn-sm" type="button" onclick="pintarReporteColumnas()">Columnas</button>
      ${total || a.datos.length ? `<button class="btn btn-acento btn-sm" type="button" id="repAplicar">
        <i class="fas fa-check"></i> ${total ? `Guardar ${total} cambio${total === 1 ? '' : 's'}`
          : `Guardar ${etiquetaDatos}`}</button>` : ''}
    </div>
    <div id="repProgreso"></div>`;
  const b = $('#repAplicar');
  if (b) b.addEventListener('click', aplicarReporte);
}

async function aplicarReporte() {
  const a = REPORTE.analisis;
  const btn = $('#repAplicar');
  const prog = $('#repProgreso');
  if (!window.sbClient || !a) return;
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…';
  try {
    // Las pólizas primero: la forma de pago decide qué recibos existen. Con
    // `.select()`, porque un update que el RLS no deja pasar no da error.
    for (const c of a.cambios) {
      const { data, error } = await sbClient.from('polizas')
        .update({ forma_pago: c.forma_pago, cobro_automatico: c.cobro_automatico })
        .eq('id', c.p.id).select('id');
      if (error) throw error;
      if (!data || !data.length) {
        throw Object.assign(new Error(`no tienes permiso para cambiar la póliza ${c.p.numero_poliza}`), { permiso: true });
      }
    }
    for (const f of a.despagar) {
      const { error } = await sbClient.from('recibos_pagados').delete()
        .eq('poliza_id', f.poliza.id).eq('fecha_recibo', f.recibo.fecha);
      if (error) throw error;
    }
    // Lo pagado, de una vez. Si alguien marcó uno entretanto, no choca.
    if (a.pagar.length) {
      const { error } = await sbClient.from('recibos_pagados')
        .upsert(a.pagar.map((r) => ({ poliza_id: r.poliza.id, fecha_recibo: r.fecha })),
                { onConflict: 'poliza_id,fecha_recibo', ignoreDuplicates: true });
      if (error) throw error;
    }
    // Monto, folio y estatus, al final: no cambian qué se cobra, y si esto
    // falla, lo demás ya quedó. Sin `ignoreDuplicates`: el reporte nuevo
    // actualiza la fila (`on conflict do update`), y lo que guardó uno más
    // nuevo ya lo quitó analizarReporte.
    if (a.datos.length) {
      const fecha_reporte = new Date(REPORTE.corteMs).toISOString();
      const { error } = await sbClient.from('recibos_reporte')
        .upsert(a.datos.map((d) => ({ poliza_id: d.poliza.id, fecha_recibo: d.fecha, folio: d.folio || null,
          monto: d.monto, moneda: d.moneda, estatus: d.estatus || null, fecha_reporte })),
                { onConflict: 'poliza_id,fecha_recibo' });
      if (error) throw error;
    }
    // Lo marcado a mano en esta visita ya no manda sobre lo que se guardó.
    a.despagar.forEach((f) => PAGADOS_AQUI.delete(claveRecibo(f.poliza.id, f.recibo.fecha)));
    a.cambios.forEach((c) => AUTOMATICOS_AQUI.delete(c.p.id));
    const q = queDatosReporte(a.datos);
    const listo = [a.pagar.length && 'Lo marcado como pagado se puede deshacer al pie de Cobranza.',
      a.datos.length && `${q.texto[0].toUpperCase()}${q.texto.slice(1)} de cada recibo ya ${q.plural ? 'salen' : 'sale'} en Cobranza.`,
    ].filter(Boolean).join(' ');
    prog.innerHTML = `<p class="imp-ok"><i class="fas fa-circle-check"></i> Listo.${listo ? ' ' + listo : ''}</p>`;
    btn.innerHTML = 'Guardado';
    await cargarCartera();
    // Lo que esté a la vista: la pestaña Cobranza con su conteo y los bloques
    // de «Mi día». Las demás pestañas no enseñan nada de lo que cambió.
    repintarMiDia();
    setTimeout(() => closeModal('modalReporte'), 1800);
  } catch (e) {
    console.error(e);
    // Safari dice «Load failed» donde Chrome dice «Failed to fetch».
    const sinRed = /failed to fetch|network|load failed/i.test(e.message || '');
    const motivo = sinRed ? 'no hay conexión con el servidor' : (e.message || 'error desconocido');
    // Reintentar sirve con la red, no con un permiso que falta.
    prog.innerHTML = `<p class="imp-error">No se pudo guardar: ${esc(motivo)}.
      ${e.permiso ? '' : 'Vuelve a intentarlo: lo que ya quedó guardado no se duplica.'}</p>`;
    btn.disabled = false;
    btn.innerHTML = 'Reintentar';
  }
}

/* ===========================================================================
   21. Cartera — pantallas portadas de la mini-app vieja

   Equipo (Director) · Clientes y Actividad (Agente). Se apoyan en la misma
   `v_resumen_agente` y en las tablas `clientes` y `actividad` que ya usaba
   `cartera/`, pero pintadas con los componentes del panel.
   =========================================================================== */

const EQUIPO = { filas: [], actividad: [], cargado: false, error: '' };

async function cargarEquipo() {
  if (!window.sbClient) { EQUIPO.error = 'Sin conexión a la base.'; EQUIPO.cargado = true; return; }
  const hace30 = new Date(Date.now() - 30 * 86400000).toISOString();
  try {
    // La cartera hace falta para poder desglosar los números al hacer clic;
    // sin ella la tabla se vería igual pero las celdas no abrirían nada.
    const [resumen, act, cli] = await Promise.all([
      sbClient.from('v_resumen_agente').select('*').order('prima_bajo_gestion', { ascending: false }),
      sbClient.from('actividad')
        .select('id, agente_id, cliente_id, tipo, descripcion, fecha, resultado')
        .gte('fecha', hace30).order('fecha', { ascending: false }),
      sbClient.from('clientes').select('id, nombre'),
      CARTERA.cargado ? Promise.resolve() : cargarCartera(),
    ]);
    if (resumen.error) throw resumen.error;
    if (act.error)     throw act.error;
    if (cli.error)     throw cli.error;
    EQUIPO.filas = resumen.data || [];
    const nombre = new Map((cli.data || []).map((c) => [c.id, c.nombre]));
    EQUIPO.actividad = (act.data || []).map((a) => ({ ...a, cliente_nombre: nombre.get(a.cliente_id) || '—' }));
    EQUIPO.error = '';
  } catch (e) {
    EQUIPO.error = e.message || 'No se pudo leer el equipo.';
    console.warn('Equipo:', e);
  }
  EQUIPO.cargado = true;
}

/* Los mismos filtros que usa `v_resumen_agente` para contar. Se definen una
   sola vez y los usan la tabla y el desglose: si divergen, el número de la
   celda no coincide con lo que se abre al hacer clic, que es peor que no
   poder hacer clic. */
const VIVA = (p) => p.estatus === 'activa' || p.estatus === 'por_vencer';

const DETALLE_EQUIPO = {
  polizas: {
    titulo: 'Pólizas vigentes',
    filtrar: (id) => CARTERA.polizas.filter((p) => p.agente_id === id && VIVA(p)),
  },
  vencen: {
    // Sin límite inferior, igual que la vista: una póliza ya vencida y sin
    // renovar sigue siendo trabajo pendiente, no algo que deba desaparecer.
    titulo: 'Vencen en 30 días',
    filtrar: (id) => CARTERA.polizas.filter((p) => p.agente_id === id && VIVA(p) &&
      diasPara(p.fecha_vencimiento) <= 30),
  },
  oportunidades: {
    titulo: 'Oportunidades abiertas',
    filtrar: (id) => CARTERA.oportunidades.filter((o) => o.agente_id === id),
  },
  actividad: {
    titulo: 'Actividad de los últimos 30 días',
    filtrar: (id) => EQUIPO.actividad.filter((a) => a.agente_id === id),
  },
};

function seccionEquipo() {
  if (!EQUIPO.cargado) return '<p class="admin-vacio"><i class="fas fa-spinner fa-spin"></i> Cargando equipo…</p>';
  if (EQUIPO.error)   return `<p class="admin-vacio">${esc(EQUIPO.error)}</p>`;
  if (!EQUIPO.filas.length) return `
    <h1 class="admin-page-title">Equipo</h1>
    <p class="admin-page-sub">Cómo va la cartera de cada quien</p>
    <p class="admin-vacio">Todavía no hay agentes con cartera.</p>`;

  const total = (campo) => EQUIPO.filas.reduce((s, f) => s + Number(f[campo] || 0), 0);

  return `
    <h1 class="admin-page-title">Equipo</h1>
    <p class="admin-page-sub">Cómo va la cartera de cada quien</p>

    <div class="kpi-grid">
      ${kpi('fa-file-contract', 'Pólizas del equipo', total('polizas_vigentes'), 'vigentes')}
      ${kpi('fa-coins', 'Prima bajo gestión', money(total('prima_bajo_gestion')), 'suma del equipo')}
      ${kpi('fa-triangle-exclamation', 'Vencen en 30 días', total('vencen_30d'), 'de todo el equipo',
            total('vencen_30d') ? 'alerta' : '')}
      ${kpi('fa-lightbulb', 'Oportunidades nuevas', total('oportunidades_nuevas'), 'sin trabajar')}
    </div>

    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr>
          <th>Agente</th><th>Zona</th>
          <th class="col-num">Pólizas</th><th class="col-num">Prima</th>
          <th class="col-num">Vencen 30d</th><th class="col-num">Oportunidades</th>
          <th class="col-num">Actividad 30d</th><th>Estado</th>
        </tr></thead>
        <tbody>
          ${EQUIPO.filas.map((f) => {
            const inactivo = f.suspended || !f.activo;
            // Abiertas = nuevas + en proceso, el mismo criterio que Cartera.
            // La vista las cuenta por separado; si aquí se usara solo
            // `oportunidades_nuevas`, el desglose mostraría más de las que
            // dice el número.
            const oport = Number(f.oportunidades_nuevas || 0) + Number(f.oportunidades_en_proceso || 0);
            const abridor = (tipo, n, dentro) => Number(n) > 0
              ? `<button class="celda-link" data-agente-id="${esc(f.usuario_id)}" data-detalle="${tipo}"
                   title="Ver el detalle">${dentro}</button>`
              : dentro;
            return `<tr>
              <td><b>${esc(f.agente_nombre)}</b><br><span class="tabla-sub">${esc(f.email || '')}</span></td>
              <td>${esc(f.zona || '—')}</td>
              <td class="col-num">${abridor('polizas', f.polizas_vigentes, String(f.polizas_vigentes || 0))}</td>
              <td class="col-num">${money(f.prima_bajo_gestion)}</td>
              <td class="col-num">${abridor('vencen', f.vencen_30d,
                    Number(f.vencen_30d) ? `<span class="pill pill-warn pill-sm">${f.vencen_30d}</span>` : '0')}</td>
              <td class="col-num">${abridor('oportunidades', oport, String(oport))}</td>
              <td class="col-num">${abridor('actividad', f.actividad_30d,
                    Number(f.actividad_30d) === 0 && Number(f.polizas_vigentes) > 0
                      ? '<span class="pill pill-err pill-sm">0</span>' : String(f.actividad_30d || 0))}</td>
              <td><span class="pill ${inactivo ? 'pill-off' : 'pill-ok'} pill-sm">
                    ${f.suspended ? 'Suspendido' : f.activo ? 'Activo' : 'Inactivo'}</span></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>

    <p class="admin-nota"><i class="fas fa-circle-info"></i>
      Los números subrayados se abren: dale clic y ves exactamente qué pólizas,
      qué vencimientos o qué contactos hay detrás, para poder decirle al agente
      en qué tiene que trabajar. «Actividad 30d» en rojo es un agente con
      pólizas a su nombre que no ha registrado un solo contacto en el último
      mes: la señal más temprana de una cartera que se va a caer en la
      renovación.</p>`;
}

/* ── Desglose de una celda de Equipo ──────────────────────────────────────── */
function activarEquipo() {
  $$('.celda-link').forEach((b) => b.addEventListener('click', () =>
    abrirDetalleEquipo(b.dataset.agenteId, b.dataset.detalle)));
}

function abrirDetalleEquipo(usuarioId, tipo) {
  const def = DETALLE_EQUIPO[tipo];
  const fila = EQUIPO.filas.find((f) => f.usuario_id === usuarioId);
  if (!def || !fila) return;
  const datos = def.filtrar(usuarioId);

  const tabla = (cabeceras, filas) => `
    <div class="admin-table-wrap detalle-tabla">
      <table class="admin-table">
        <thead><tr>${cabeceras.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
        <tbody>${filas.join('')}</tbody>
      </table>
    </div>`;

  let cuerpo;
  if (!datos.length) {
    cuerpo = '<p class="admin-vacio">Nada que mostrar aquí.</p>';
  } else if (tipo === 'polizas' || tipo === 'vencen') {
    const total = datos.reduce((s, p) => s + Number(p.prima_anual || 0), 0);
    cuerpo = tabla(['Cliente', 'Ramo', 'Póliza', 'Prima', 'Vence', tipo === 'vencen' ? 'Faltan' : 'Estatus'],
      datos.slice().sort((a, b) => a.fecha_vencimiento.localeCompare(b.fecha_vencimiento)).map((p) => {
        const d = diasPara(p.fecha_vencimiento);
        const e = ESTATUS_POLIZA[p.estatus] || { txt: p.estatus, clase: 'pill-off' };
        return `<tr>
          <td><b>${esc(p.cliente_nombre)}</b>${waLink(p.cliente_telefono)
              // En «Vencen», el chat abre con el recordatorio ya escrito,
              // firmado por el Director y remitiendo al agente.
              ? `<br><a class="tabla-sub" target="_blank" rel="noopener"
                   href="${esc(waLink(p.cliente_telefono, tipo === 'vencen' ? mensajeRenovacion(p) : ''))}">
                   <i class="fab fa-whatsapp"></i> ${esc(p.cliente_telefono)}</a>` : ''}</td>
          <td>${esc((RAMOS[p.ramo] || {}).label || p.ramo)}</td>
          <td class="col-num">${esc(p.numero_poliza)}</td>
          <td class="col-num">${money(p.prima_anual)}</td>
          <td>${fechaCorta(p.fecha_vencimiento)}</td>
          <td>${tipo === 'vencen'
              ? `<span class="pill ${d < 0 ? 'pill-err' : d <= 15 ? 'pill-err' : 'pill-warn'} pill-sm">
                   ${d < 0 ? `vencida hace ${-d} d` : d === 0 ? 'hoy' : `en ${d} d`}</span>
                 <br>${lineaUltimoContacto(p)}`
              : `<span class="pill ${e.clase} pill-sm">${e.txt}</span>`}</td>
        </tr>`;
      }))
      + `<p class="detalle-total">Prima anual sumada: <b>${money(total)}</b></p>`;
  } else if (tipo === 'oportunidades') {
    cuerpo = tabla(['Cliente', 'Tipo', 'Ramo sugerido', 'Por qué', 'Valor est.'],
      datos.map((o) => {
        const t = OPORTUNIDAD_ETIQUETA[o.tipo] || { txt: o.tipo, clase: 'pill-off' };
        return `<tr>
          <td><b>${esc(o.cliente_nombre)}</b></td>
          <td><span class="pill ${t.clase} pill-sm">${t.txt}</span></td>
          <td>${o.ramo_sugerido ? esc((RAMOS[o.ramo_sugerido] || {}).label || o.ramo_sugerido) : '—'}</td>
          <td class="tabla-motivo">${esc(o.motivo)}</td>
          <td class="col-num">${o.valor_estimado ? money(o.valor_estimado) : '—'}</td>
        </tr>`;
      }));
  } else {
    cuerpo = `<ul class="act-lista">${datos.map((a) => {
      const t = TIPO_ACTIVIDAD[a.tipo] || { txt: a.tipo, icono: 'fa-circle' };
      const r = RESULTADO_ACTIVIDAD[a.resultado];
      const d = Math.round((Date.now() - new Date(a.fecha)) / 86400000);
      return `<li class="act-item">
        <span class="act-icono"><i class="fa${a.tipo === 'whatsapp' ? 'b' : 's'} ${t.icono}"></i></span>
        <div class="act-cuerpo">
          <div class="act-cabeza"><b>${esc(a.cliente_nombre)}</b>
            <span class="tabla-sub">${t.txt} · ${d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`}</span></div>
          <p class="act-texto">${esc(a.descripcion)}</p>
        </div>
        ${r ? `<span class="pill ${r.clase} pill-sm">${r.txt}</span>` : ''}
      </li>`;
    }).join('')}</ul>`;
  }

  const viejo = $('#modalDetalle');
  if (viejo) viejo.remove();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modalDetalle">
      <div class="modal modal-ancho">
        <div class="modal-header">
          <div>
            <h3 class="modal-title">${def.titulo}</h3>
            <p class="modal-sub">${esc(fila.agente_nombre)} · ${datos.length} registro(s)</p>
          </div>
          <button class="modal-close" onclick="closeModal('modalDetalle')"><i class="fas fa-times"></i></button>
        </div>
        ${cuerpo}
      </div>
    </div>`);
  openModal('modalDetalle');
}

/* ── Clientes (panel del Agente) ─────────────────────────────────────────── */
const CLIENTES = { filas: [], cargado: false, error: '', filtro: '' };

async function cargarClientes() {
  if (!window.sbClient) { CLIENTES.error = 'Sin conexión a la base.'; CLIENTES.cargado = true; return; }
  try {
    // El RLS ya limita a los propios; no hace falta filtrar por agente aquí.
    const { data, error } = await sbClient
      .from('clientes').select('id, nombre, telefono, email, rfc, cita_origen_id, created_at').order('nombre');
    if (error) throw error;
    CLIENTES.filas = data || [];
    CLIENTES.error = '';
  } catch (e) {
    CLIENTES.error = e.message || 'No se pudieron leer los clientes.';
    console.warn('Clientes:', e);
  }
  CLIENTES.cargado = true;
}

function seccionClientes() {
  if (!CLIENTES.cargado) return '<p class="admin-vacio"><i class="fas fa-spinner fa-spin"></i> Cargando clientes…</p>';
  if (CLIENTES.error)   return `<p class="admin-vacio">${esc(CLIENTES.error)}</p>`;

  const q = normaliza(CLIENTES.filtro);
  const lista = q ? CLIENTES.filas.filter((c) =>
    normaliza(c.nombre).includes(q) || String(c.telefono || '').includes(CLIENTES.filtro.trim())) : CLIENTES.filas;

  return `
    <h1 class="admin-page-title">Mis clientes</h1>
    <p class="admin-page-sub">${CLIENTES.filas.length} en tu cartera</p>

    <div class="admin-acciones-top cli-barra">
      <input class="form-input cli-buscar" id="cliBuscar" placeholder="Buscar por nombre o teléfono…"
             value="${esc(CLIENTES.filtro)}" />
      <button class="btn btn-acento btn-sm" onclick="abrirNuevoCliente()">
        <i class="fas fa-user-plus"></i> Nuevo cliente
      </button>
    </div>

    ${lista.length ? `
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Cliente</th><th>Teléfono</th><th>Correo</th><th>RFC</th><th></th></tr></thead>
          <tbody>
            ${lista.map((c) => `<tr>
              <td><b>${esc(c.nombre)}</b></td>
              <td class="col-num">${esc(c.telefono || '—')}</td>
              <td>${esc(c.email || '—')}</td>
              <td class="col-num">${esc(c.rfc || '—')}</td>
              <td>${waLink(c.telefono) ? `<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener"
                    href="${esc(waLink(c.telefono))}">
                    <i class="fab fa-whatsapp"></i></a>` : ''}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>`
    : `<p class="admin-vacio">${CLIENTES.filas.length
        ? 'Ningún cliente coincide con esa búsqueda.'
        : 'Todavía no tienes clientes. Impórtalos desde Cartera o da de alta uno aquí.'}</p>`}`;
}

/* Un solo punto de repintado: la sección se vuelve a generar y se reengancha
   sola. Evita pasar la función a sí misma por parámetro. */
function repintarClientes() {
  const main = $('#paMain');
  if (!main) return;
  main.innerHTML = seccionClientes();
  activarClientes();
}

function activarClientes() {
  const inp = $('#cliBuscar');
  if (!inp) return;
  inp.addEventListener('input', () => {
    CLIENTES.filtro = inp.value;
    repintarClientes();
    // Repintar reemplaza el input, así que hay que devolver el foco y dejar el
    // cursor al final o se escribe al revés.
    const nuevo = $('#cliBuscar');
    if (nuevo) { nuevo.focus(); nuevo.setSelectionRange(nuevo.value.length, nuevo.value.length); }
  });
}

/* `citaId` opcional: cuando se entra desde una cita ya atendida, llega
   preseleccionada. Es lo que llena `clientes.cita_origen_id`, la columna que
   permite saber cuántas de las citas que llegan del directorio terminan en
   venta — el número que dice si el producto sirve. Estaba en el esquema desde
   el principio y nadie la llenaba. */
async function abrirNuevoCliente(citaId) {
  // Al entrar desde una cita puede que los clientes no estén cargados: sin
  // ellos no se sabe qué citas ya produjeron uno y se ofrecerían repetidas.
  if (!CLIENTES.cargado) await cargarClientes();

  // Se regenera cada vez en vez de reutilizarse: la lista de citas elegibles
  // cambia conforme se registran clientes, y un modal cacheado la mostraría
  // desactualizada.
  const viejo = $('#modalCliente');
  if (viejo) viejo.remove();

  // Solo las citas que ya se atendieron y que todavía no tienen cliente: una
  // cita produce un cliente, no varios.
  const usadas = new Set(CLIENTES.filas.map((c) => c.cita_origen_id).filter(Boolean));
  const elegibles = misCitasDeHoy().filter((c) =>
    ['completada', 'confirmada'].includes(c.estado) && !usadas.has(c.id));

  const cita = elegibles.find((c) => c.id === citaId) || null;

  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modalCliente">
      <div class="modal">
        <div class="modal-header">
          <h3 class="modal-title">Nuevo cliente</h3>
          <button class="modal-close" onclick="closeModal('modalCliente')"><i class="fas fa-times"></i></button>
        </div>
        <div class="form-group">
          <label class="form-label" for="cliCita">¿De qué cita salió?</label>
          <select class="form-input" id="cliCita">
            <option value="">— no vino de una cita —</option>
            ${elegibles.map((c) => `<option value="${esc(c.id)}"
              ${c.id === citaId ? 'selected' : ''}>${esc(c.cliente)} · ${fechaCorta(c.fecha)}
              · ${esc((RAMOS[c.ramo] || {}).label || c.ramo || 'sin ramo')}</option>`).join('')}
          </select>
          <p class="modal-texto imp-nota">Con esto se puede medir cuántas de las
            citas que te llegan terminan en venta. Si el cliente te buscó por
            fuera, déjalo en «no vino de una cita».</p>
        </div>
        <div class="form-group">
          <label class="form-label" for="cliNombre">Nombre *</label>
          <input class="form-input" id="cliNombre" autocomplete="off"
                 value="${esc(cita ? cita.cliente : '')}" />
        </div>
        <div class="imp-mapeo">
          <div class="form-group"><label class="form-label" for="cliTel">Teléfono</label>
            <input class="form-input" id="cliTel" placeholder="+52..."
                   value="${esc(cita ? (cita.wa || '') : '')}" /></div>
          <div class="form-group"><label class="form-label" for="cliMail">Correo</label>
            <input class="form-input" id="cliMail" type="email" /></div>
          <div class="form-group"><label class="form-label" for="cliRfc">RFC</label>
            <input class="form-input" id="cliRfc" /></div>
          <div class="form-group"><label class="form-label" for="cliNac">Fecha de nacimiento</label>
            <input class="form-input" id="cliNac" type="date" /></div>
        </div>
        <div class="modal-acciones">
          <button class="btn btn-ghost btn-sm" onclick="closeModal('modalCliente')">Cancelar</button>
          <button class="btn btn-acento btn-sm" id="cliGuardar">
            <i class="fas fa-floppy-disk"></i> Guardar
          </button>
        </div>
        <div id="cliAviso"></div>
      </div>
    </div>`);

  // Al elegir una cita se copian nombre y teléfono, que ya los dio el cliente
  // al agendar: volverlos a teclear es una fuente de errores de dedo.
  $('#cliCita').addEventListener('change', (ev) => {
    const c = elegibles.find((x) => x.id === ev.target.value);
    if (!c) return;
    $('#cliNombre').value = c.cliente || '';
    if (!$('#cliTel').value) $('#cliTel').value = c.wa || '';
  });

  $('#cliGuardar').addEventListener('click', guardarCliente);
  openModal('modalCliente');
  $('#cliNombre').focus();
}

async function guardarCliente() {
  const aviso = $('#cliAviso');
  const nombre = $('#cliNombre').value.trim();
  if (!nombre) { aviso.innerHTML = '<p class="imp-error">El nombre es obligatorio.</p>'; return; }
  if (!window.sbClient || !MI_USUARIO_ID) {
    aviso.innerHTML = '<p class="imp-error">No se pudo identificar tu cuenta.</p>'; return;
  }
  const btn = $('#cliGuardar');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…';
  try {
    const { error } = await sbClient.from('clientes').insert({
      agente_id: MI_USUARIO_ID,
      nombre,
      telefono: $('#cliTel').value.trim() || null,
      email: $('#cliMail').value.trim() || null,
      rfc: $('#cliRfc').value.trim() || null,
      fecha_nacimiento: $('#cliNac').value || null,
      // De aquí sale la métrica de conversión. Vacío significa que el cliente
      // llegó por otro lado, y eso también es información.
      cita_origen_id: $('#cliCita').value || null,
    });
    if (error) throw error;
    CLIENTES.cargado = false;
    await cargarClientes();
    closeModal('modalCliente');
    // El modal se puede abrir desde Mis clientes o desde una cita atendida.
    // Repintar clientes cuando se está en citas dejaría la pantalla equivocada.
    if ($('#cliBuscar')) repintarClientes();
    else showToast(`${nombre} quedó registrado como tu cliente.`);
  } catch (e) {
    aviso.innerHTML = `<p class="imp-error">No se pudo guardar: ${esc(e.message || 'error')}</p>`;
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-floppy-disk"></i> Guardar';
  }
}

/* ── Actividad (panel del Agente) ────────────────────────────────────────────
   Cada llamada, WhatsApp o visita que se registra aquí es lo que alimenta la
   regla de «póliza que vence sin contacto reciente» y la columna en rojo del
   panel de Equipo. Sin esto la cartera es una lista muerta.                  */
const ACTIVIDAD = { filas: [], clientes: [], cargado: false, error: '' };

const TIPO_ACTIVIDAD = {
  llamada:    { txt: 'Llamada',     icono: 'fa-phone' },
  whatsapp:   { txt: 'WhatsApp',    icono: 'fa-whatsapp' },
  visita:     { txt: 'Visita',      icono: 'fa-handshake' },
  cotizacion: { txt: 'Cotización',  icono: 'fa-file-invoice-dollar' },
  renovacion: { txt: 'Renovación',  icono: 'fa-rotate' },
  siniestro:  { txt: 'Siniestro',   icono: 'fa-car-burst' },
};

const RESULTADO_ACTIVIDAD = {
  pendiente:     { txt: 'Pendiente',     clase: 'pill-warn' },
  cerrado:       { txt: 'Cerrado',       clase: 'pill-ok'   },
  sin_respuesta: { txt: 'Sin respuesta', clase: 'pill-off'  },
  rechazado:     { txt: 'Rechazado',     clase: 'pill-err'  },
};

async function cargarActividad() {
  if (!window.sbClient) { ACTIVIDAD.error = 'Sin conexión a la base.'; ACTIVIDAD.cargado = true; return; }
  try {
    const [act, cli] = await Promise.all([
      sbClient.from('actividad')
        .select('id, cliente_id, tipo, descripcion, fecha, resultado')
        .order('fecha', { ascending: false }).limit(100),
      sbClient.from('clientes').select('id, nombre').order('nombre'),
    ]);
    if (act.error) throw act.error;
    if (cli.error) throw cli.error;
    ACTIVIDAD.clientes = cli.data || [];
    const porId = new Map(ACTIVIDAD.clientes.map((c) => [c.id, c.nombre]));
    ACTIVIDAD.filas = (act.data || []).map((a) => ({ ...a, cliente_nombre: porId.get(a.cliente_id) || '—' }));
    ACTIVIDAD.error = '';
  } catch (e) {
    ACTIVIDAD.error = e.message || 'No se pudo leer la actividad.';
    console.warn('Actividad:', e);
  }
  ACTIVIDAD.cargado = true;
}

function seccionActividad() {
  if (!ACTIVIDAD.cargado) return '<p class="admin-vacio"><i class="fas fa-spinner fa-spin"></i> Cargando actividad…</p>';
  if (ACTIVIDAD.error)   return `<p class="admin-vacio">${esc(ACTIVIDAD.error)}</p>`;

  const cuando = (f) => {
    const d = Math.round((Date.now() - new Date(f)) / 86400000);
    return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`;
  };

  return `
    <h1 class="admin-page-title">Actividad</h1>
    <p class="admin-page-sub">Lo que has hecho con tus clientes</p>

    ${ACTIVIDAD.clientes.length ? `
      <section class="admin-card">
        <h2>Registrar un contacto</h2>
        <div class="act-chips" id="actChips">
          ${Object.entries(TIPO_ACTIVIDAD).map(([k, v], i) => `
            <button type="button" class="chip-tipo ${i === 0 ? 'activo' : ''}" data-tipo="${k}">
              <i class="fa${k === 'whatsapp' ? 'b' : 's'} ${v.icono}"></i> ${v.txt}
            </button>`).join('')}
        </div>
        <div class="imp-mapeo">
          <div class="form-group">
            <label class="form-label">Cliente *</label>
            <select class="form-input" id="actCliente">
              ${ACTIVIDAD.clientes.map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Resultado</label>
            <select class="form-input" id="actResultado">
              <option value="">— sin definir —</option>
              ${Object.entries(RESULTADO_ACTIVIDAD).map(([k, v]) =>
                `<option value="${k}">${v.txt}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">¿Qué pasó? *</label>
          <input class="form-input" id="actDescripcion" placeholder="Le llamé para la renovación; pidió que le marque el lunes." />
        </div>
        <button class="btn btn-acento btn-sm" id="actGuardar">
          <i class="fas fa-plus"></i> Registrar
        </button>
        <div id="actAviso"></div>
      </section>`
    : '<p class="admin-vacio">Primero necesitas clientes. Impórtalos desde Cartera o da de alta uno en Mis clientes.</p>'}

    <section class="admin-card">
      <h2>Historial</h2>
      ${ACTIVIDAD.filas.length ? `
        <ul class="act-lista">
          ${ACTIVIDAD.filas.map((a) => {
            const t = TIPO_ACTIVIDAD[a.tipo] || { txt: a.tipo, icono: 'fa-circle' };
            const r = RESULTADO_ACTIVIDAD[a.resultado];
            return `<li class="act-item">
              <span class="act-icono"><i class="fa${a.tipo === 'whatsapp' ? 'b' : 's'} ${t.icono}"></i></span>
              <div class="act-cuerpo">
                <div class="act-cabeza">
                  <b>${esc(a.cliente_nombre)}</b>
                  <span class="tabla-sub">${t.txt} · ${cuando(a.fecha)}</span>
                </div>
                <p class="act-texto">${esc(a.descripcion)}</p>
              </div>
              ${r ? `<span class="pill ${r.clase} pill-sm">${r.txt}</span>` : ''}
            </li>`;
          }).join('')}
        </ul>`
      : '<p class="admin-vacio">Sin actividad registrada todavía.</p>'}
    </section>`;
}

function activarActividad() {
  const chips = $$('#actChips .chip-tipo');
  chips.forEach((c) => c.addEventListener('click', () =>
    chips.forEach((x) => x.classList.toggle('activo', x === c))));

  const btn = $('#actGuardar');
  if (btn) btn.addEventListener('click', guardarActividad);
}

async function guardarActividad() {
  const aviso = $('#actAviso');
  const desc = $('#actDescripcion').value.trim();
  const cliente = $('#actCliente').value;
  const activo = $('#actChips .chip-tipo.activo');

  if (!desc)    { aviso.innerHTML = '<p class="imp-error">Escribe qué pasó.</p>'; return; }
  if (!cliente) { aviso.innerHTML = '<p class="imp-error">Elige un cliente.</p>'; return; }
  if (!window.sbClient || !MI_USUARIO_ID) {
    aviso.innerHTML = '<p class="imp-error">No se pudo identificar tu cuenta.</p>'; return;
  }

  const btn = $('#actGuardar');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Registrando…';
  try {
    const { error } = await sbClient.from('actividad').insert({
      agente_id: MI_USUARIO_ID,
      cliente_id: cliente,
      tipo: activo ? activo.dataset.tipo : 'llamada',
      descripcion: desc,
      resultado: $('#actResultado').value || null,
    });
    if (error) throw error;
    ACTIVIDAD.cargado = false;
    await cargarActividad();
    const main = $('#paMain');
    if (main) { main.innerHTML = seccionActividad(); activarActividad(); }
  } catch (e) {
    aviso.innerHTML = `<p class="imp-error">No se pudo registrar: ${esc(e.message || 'error')}</p>`;
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-plus"></i> Registrar';
  }
}

/* ===========================================================================
   22. Ordenar la lista de agentes (panel del Director)

   Sirve para premiar a quien va bien y ver a quién hay que acompañar. Y es
   la base de lo que viene después: decidir el orden en que salen en el sitio
   público. El esquema ya tiene `es_destacado` y `top10` para eso.
   =========================================================================== */

let ORDEN_AGENTES = 'prima';

const ORDENES_PANEL = [
  { clave: 'prima',        txt: 'Más prima colocada',
    pie:  'ordenados por prima bajo gestión',
    nota: 'Prima anual de las pólizas vigentes que tiene cada uno. Es la medida de venta más honesta que hay en la base; las citas solo dicen quién tuvo la conversación, no quién cerró.' },
  { clave: 'prima_asc',    txt: 'Menos prima colocada',
    pie:  'los de menor cartera primero',
    nota: 'Los de abajo son los que necesitan acompañamiento. Ojo con los recién llegados: aparecen aquí sin que signifique mal desempeño.' },
  { clave: 'polizas',      txt: 'Más pólizas',
    pie:  'ordenados por número de pólizas',
    nota: 'Cuenta operaciones, no dinero. Alguien con muchas pólizas chicas sale arriba de quien colocó una empresarial grande.' },
  { clave: 'rating',       txt: 'Mejor calificados',
    pie:  'ordenados por calificación ponderada',
    nota: 'No es el promedio a secas: quien tiene una sola reseña de 5★ no está por encima de quien tiene 40 promediando 4.8. Las calificaciones con pocas opiniones se acercan al promedio del equipo hasta que juntan historial. Los que no tienen ninguna reseña van al final: todavía no hay nada que juzgar.' },
  { clave: 'rating_asc',   txt: 'Peor calificados',
    pie:  'los peor calificados primero',
    nota: 'Mismo cálculo ponderado, al revés, y solo entre quienes SÍ tienen reseñas. Un agente sin reseñas no es un agente malo: es uno nuevo, y ocuparía el lugar del que de verdad tiene un problema.' },
  { clave: 'citas',        txt: 'Más citas atendidas',
    pie:  'ordenados por citas',
    nota: 'Mide actividad, no resultado: son las conversaciones que tuvo, hayan cerrado o no.' },
  { clave: 'abandono',     txt: 'Cartera sin seguimiento',
    pie:  'los que no han contactado a nadie primero',
    nota: 'Agentes con pólizas a su nombre y ningún contacto registrado en 30 días. Es donde se pierde una renovación sin que nadie se entere.' },
  { clave: 'nombre',       txt: 'Nombre (A-Z)',
    pie:  'en orden alfabético',
    nota: 'Sin criterio de desempeño, para cuando solo buscas a alguien.' },
];

/* Lo que cada agente tiene en cartera. Se cruza por `usuario_id`, que la vista
   pública no expone, así que se pasa por `v_resumen_agente` (cargado en
   Equipo) y, si no está, se cae a los agregados de la propia vista. */
function carteraDe(a) {
  const fila = EQUIPO.filas.find((f) => f.agente_id === a.id);
  if (fila) return {
    polizas: Number(fila.polizas_vigentes || 0),
    prima: Number(fila.prima_bajo_gestion || 0),
    actividad: Number(fila.actividad_30d || 0),
  };
  return { polizas: 0, prima: 0, actividad: 0 };
}

/* Cuántas reseñas hacen falta para que la calificación propia pese más que el
   promedio del equipo. Con 5, alguien con 5 opiniones va mitad y mitad. */
const RESENAS_PARA_CONFIAR = 5;

function notaPonderada(a) {
  const conNota = AGENTES.filter((x) => Number(x.num_resenas || 0) > 0);
  const promedioEquipo = conNota.length
    ? conNota.reduce((s, x) => s + Number(x.calificacion || 0), 0) / conNota.length : 0;
  const v = Number(a.num_resenas || 0);
  const R = Number(a.calificacion || 0);
  if (!v) return 0;
  return (v / (v + RESENAS_PARA_CONFIAR)) * R
       + (RESENAS_PARA_CONFIAR / (v + RESENAS_PARA_CONFIAR)) * promedioEquipo;
}

function ordenarAgentesPanel(lista, clave) {
  const c = (a) => carteraDe(a);
  const conResenas = (a) => Number(a.num_resenas || 0) > 0;

  const criterios = {
    prima:     (a, b) => c(b).prima - c(a).prima,
    prima_asc: (a, b) => c(a).prima - c(b).prima,
    polizas:   (a, b) => c(b).polizas - c(a).polizas,
    citas:     (a, b) => (b.num_citas || 0) - (a.num_citas || 0),
    nombre:    (a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'),

    // Promedio ponderado, no el crudo. Con el crudo, alguien con UNA reseña de
    // 5★ le gana a quien tiene 40 promediando 4.8, que es justo lo contrario de
    // lo que el Director necesita ver. Se mezcla la calificación de cada uno
    // con el promedio del equipo, dándole peso según cuántas reseñas tenga:
    // pocas opiniones tiran al promedio general, muchas mandan por sí solas.
    // Es el mismo cálculo con el que IMDb evita que dos votos encabecen la
    // lista. Los que no tienen ninguna reseña van al final en los dos sentidos:
    // no son ni los mejores ni los peores, todavía no tienen historial.
    rating:     (a, b) => (conResenas(b) - conResenas(a)) || (notaPonderada(b) - notaPonderada(a)),
    rating_asc: (a, b) => (conResenas(b) - conResenas(a)) || (notaPonderada(a) - notaPonderada(b)),

    // Primero quien tiene cartera y cero contactos; entre ellos, el de más
    // prima en riesgo. Quien no tiene pólizas no puede estar abandonándolas.
    abandono: (a, b) => {
      const ca = c(a), cb = c(b);
      const riesgo = (x) => (x.polizas > 0 && x.actividad === 0) ? 1 : 0;
      return riesgo(cb) - riesgo(ca) || cb.prima - ca.prima;
    },
  };
  return lista.sort(criterios[clave] || criterios.prima);
}

/* Un solo punto de repintado y de enganche, como en Clientes. La cartera de
   cada agente sale de `v_resumen_agente`; si todavía no está cargada, la lista
   se pinta igual —con ceros en la columna Cartera— y se repinta al llegar, en
   vez de dejar la sección en blanco esperando. */
function repintarAgentes() {
  const main = $('#pdMain');
  if (!main) return;
  main.innerHTML = SECCIONES_DIRECTOR.agentes();
  activarGestionAgentes();
  const sel = $('#agOrden');
  if (sel) sel.addEventListener('change', () => { ORDEN_AGENTES = sel.value; repintarAgentes(); });

  if (!EQUIPO.cargado && window.sbClient) cargarEquipo().then(repintarAgentes);
}

/* ===========================================================================
   23. Cuenta — cambiar correo de acceso, contraseña y datos propios

   Hay DOS correos y confundirlos es lo más fácil del mundo:
     · el de Supabase Auth  → la credencial con la que entras
     · `usuarios.email`     → un dato de contacto que se muestra en el panel
   Cambiar uno no cambia el otro, y la pantalla lo dice explícitamente.
   =========================================================================== */

let CORREO_ACCESO = '';

async function cargarCorreoAcceso() {
  if (!window.sbClient) return;
  try {
    const { data } = await sbClient.auth.getUser();
    CORREO_ACCESO = (data && data.user && data.user.email) || '';
  } catch (e) { console.warn('No se pudo leer el correo de acceso:', e.message); }
}

/* Supabase deja cambiar contraseña con solo tener la sesión abierta. Eso
   significa que una sesión olvidada en una computadora ajena basta para
   quedarse con la cuenta. Se exige la contraseña actual, y la única forma de
   comprobarla es intentar iniciar sesión con ella: si falla, no se toca nada.
   Un intento fallido no cierra la sesión que ya estaba abierta. */
async function confirmarPasswordActual(actual) {
  const { error } = await sbClient.auth.signInWithPassword({
    email: CORREO_ACCESO, password: actual,
  });
  if (error) throw new Error('La contraseña actual no es correcta.');
}

/* Campo de contraseña con el botón de ojo. Usa el mismo `.pass-wrap` y el
   mismo `togglePassword()` que el modal de acceso, para que se comporte igual
   en todo el sitio en vez de tener dos implementaciones que se separan. */
function campoPassword(id, etiqueta, autocomplete, nota) {
  return `
    <div class="form-group">
      <label class="form-label" for="${id}">${etiqueta}</label>
      <div class="pass-wrap">
        <input class="form-input" id="${id}" type="password" autocomplete="${autocomplete}" />
        <button type="button" class="pass-toggle" aria-label="Mostrar contraseña"
                onclick="togglePassword(this)"><i class="fas fa-eye"></i></button>
      </div>
      ${nota ? `<p class="modal-texto imp-nota">${nota}</p>` : ''}
    </div>`;
}

function modalCuenta(id, titulo, cuerpo, textoBoton) {
  const viejo = $('#' + id);
  if (viejo) viejo.remove();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="${id}">
      <div class="modal">
        <div class="modal-header">
          <h3 class="modal-title">${titulo}</h3>
          <button class="modal-close" onclick="closeModal('${id}')"><i class="fas fa-times"></i></button>
        </div>
        ${cuerpo}
        <div class="modal-acciones">
          <button class="btn btn-ghost btn-sm" onclick="closeModal('${id}')">Cancelar</button>
          <button class="btn btn-acento btn-sm" id="${id}Ok">${textoBoton}</button>
        </div>
        <div id="${id}Aviso"></div>
      </div>
    </div>`);
  openModal(id);
}

function abrirCambioPassword() {
  modalCuenta('modalPass', 'Cambiar contraseña', `
    ${campoPassword('passActual', 'Contraseña actual', 'current-password')}
    ${campoPassword('passNueva', 'Contraseña nueva', 'new-password',
      'Mínimo 8 caracteres. Guárdala en tu gestor de contraseñas. Si se te olvida, ' +
      'se recupera con «¿Olvidaste tu contraseña?» en la pantalla de acceso, y ese ' +
      'enlace llega al correo de acceso: tiene que ser una bandeja que abras de verdad.')}
    ${campoPassword('passRepite', 'Repite la nueva', 'new-password')}`, 'Cambiar contraseña');

  $('#modalPassOk').addEventListener('click', async () => {
    const aviso = $('#modalPassAviso');
    const actual = $('#passActual').value;
    const nueva  = $('#passNueva').value;
    const repite = $('#passRepite').value;
    const fallar = (m) => { aviso.innerHTML = `<p class="imp-error">${esc(m)}</p>`; };

    if (!actual)              return fallar('Escribe tu contraseña actual.');
    if (nueva.length < 8)     return fallar('La nueva debe tener al menos 8 caracteres.');
    if (nueva !== repite)     return fallar('Las dos contraseñas nuevas no coinciden.');
    if (nueva === actual)     return fallar('La nueva es igual a la actual.');
    if (!window.sbClient)     return fallar('Sin conexión a la base.');

    const btn = $('#modalPassOk');
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Cambiando…';
    aviso.innerHTML = '';
    try {
      await confirmarPasswordActual(actual);
      const { error } = await sbClient.auth.updateUser({ password: nueva });
      if (error) throw error;
      aviso.innerHTML = '<p class="imp-ok"><i class="fas fa-circle-check"></i> Listo. La próxima vez entra con la nueva.</p>';
      btn.remove();
      setTimeout(() => closeModal('modalPass'), 2200);
    } catch (e) {
      btn.disabled = false;
      btn.innerHTML = 'Cambiar contraseña';
      fallar(e.message || 'No se pudo cambiar.');
    }
  });
}

function abrirCambioCorreo() {
  modalCuenta('modalCorreo', 'Cambiar correo de acceso', `
    <p class="modal-texto">Hoy entras con <b>${esc(CORREO_ACCESO || '—')}</b>.</p>
    <div class="form-group">
      <label class="form-label" for="mailNuevo">Correo nuevo</label>
      <input class="form-input" id="mailNuevo" type="email" autocomplete="email" />
    </div>
    ${campoPassword('mailPass', 'Tu contraseña actual', 'current-password')}
    <p class="modal-texto imp-nota">
      <b>Ojo:</b> se manda un enlace de confirmación al correo nuevo y el
      cambio <b>no surte efecto</b> hasta que lo abras. Si pones una dirección
      que no existe, el enlace no llega y te quedas con la de siempre — no te
      quedas fuera, pero tampoco cambia nada.
    </p>`, 'Enviar confirmación');

  $('#modalCorreoOk').addEventListener('click', async () => {
    const aviso = $('#modalCorreoAviso');
    const nuevo = $('#mailNuevo').value.trim();
    const pass  = $('#mailPass').value;
    const fallar = (m) => { aviso.innerHTML = `<p class="imp-error">${esc(m)}</p>`; };

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nuevo)) return fallar('Ese correo no tiene forma válida.');
    if (nuevo.toLowerCase() === String(CORREO_ACCESO).toLowerCase()) return fallar('Es el mismo que ya usas.');
    if (!pass)            return fallar('Escribe tu contraseña actual.');
    if (!window.sbClient) return fallar('Sin conexión a la base.');

    const btn = $('#modalCorreoOk');
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Enviando…';
    aviso.innerHTML = '';
    try {
      await confirmarPasswordActual(pass);
      const { error } = await sbClient.auth.updateUser({ email: nuevo });
      if (error) throw error;
      aviso.innerHTML = `<p class="imp-ok"><i class="fas fa-circle-check"></i>
        Te mandamos un enlace a <b>${esc(nuevo)}</b>. Ábrelo para que el cambio
        surta efecto; mientras tanto sigue entrando con el correo de siempre.</p>`;
      btn.remove();
    } catch (e) {
      btn.disabled = false;
      btn.innerHTML = 'Enviar confirmación';
      fallar(e.message || 'No se pudo cambiar.');
    }
  });
}

function activarConfig() {
  const btn = $('#cfgGuardarDatos');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const aviso = $('#cfgAvisoDatos');
    const nombre = $('#cfgNombre').value.trim();
    if (!nombre) { aviso.innerHTML = '<p class="imp-error">El nombre no puede quedar vacío.</p>'; return; }
    if (!window.sbClient || !MI_USUARIO_ID) {
      aviso.innerHTML = '<p class="imp-error">Sin sesión con la base.</p>'; return;
    }
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…';
    try {
      const parche = {
        nombre,
        email: $('#cfgEmail').value.trim() || null,
        telefono: $('#cfgTel').value.trim() || null,
      };
      const { error } = await sbClient.from('usuarios').update(parche).eq('id', MI_USUARIO_ID);
      if (error) throw error;
      MI_USUARIO = Object.assign({}, MI_USUARIO, parche);
      $('#pdQuien').innerHTML = `<b>${esc(nombre)}</b>`;
      aviso.innerHTML = '<p class="imp-ok"><i class="fas fa-circle-check"></i> Guardado.</p>';
    } catch (e) {
      aviso.innerHTML = `<p class="imp-error">No se pudo guardar: ${esc(e.message || 'error')}</p>`;
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-floppy-disk"></i> Guardar';
    }
  });
}

/* ===========================================================================
   24. Afiliación — sobre qué se cobra

   No hay tabla de pagos y el precio todavía no está definido (ver §18 de
   CLAUDE.md), así que esta sección NO inventa importes. Cuenta lo único que
   nadie puede reconstruir después: cuántos días estuvo publicado cada agente.
   Ese número sale de `susp_history`, que el trigger `agentes_suspension`
   ahora sí llena.
   =========================================================================== */

const AFILIACION = { filas: [], cargado: false, error: '' };

/* Sin importes a propósito. Ponerle precio a un plan aquí sería inventarlo:
   el esquema de cobro se define con el Director antes de salir de beta. */
const PLANES = [
  { clave: 'beta',      txt: 'Beta — sin costo' },
  { clave: 'mensual',   txt: 'Mensual' },
  { clave: 'anual',     txt: 'Anual' },
  { clave: 'cortesia',  txt: 'Cortesía' },
];

async function cargarAfiliacion() {
  if (!window.sbClient) { AFILIACION.error = 'Sin conexión a la base.'; AFILIACION.cargado = true; return; }
  try {
    // De la tabla y no de la vista pública: `plan`, `susp_history` y
    // `created_at` no se exponen ahí, y con razón.
    const { data, error } = await sbClient.from('agentes')
      .select('id, nombre, plan, activo, hidden, suspended, suspended_from, susp_history, created_at')
      .order('nombre');
    if (error) throw error;
    AFILIACION.filas = data || [];
    AFILIACION.error = '';
  } catch (e) {
    AFILIACION.error = e.message || 'No se pudo leer la afiliación.';
    console.warn('Afiliación:', e);
  }
  AFILIACION.cargado = true;
}

/* Días suspendido dentro del mes en curso. Los rangos de `susp_history` pueden
   venir de meses anteriores o seguir abiertos, así que cada uno se recorta
   contra los límites del mes antes de contarlo. */
function diasSuspendidoEnMes(agente, inicioMes, hoy) {
  const rangos = Array.isArray(agente.susp_history) ? agente.susp_history.slice() : [];
  // Una suspensión en curso puede no estar todavía en el historial si viene de
  // antes del trigger; se toma de `suspended_from` para no perderla.
  if (agente.suspended && agente.suspended_from &&
      !rangos.some((r) => r.desde === agente.suspended_from && !r.hasta)) {
    rangos.push({ desde: agente.suspended_from });
  }
  let dias = 0;
  rangos.forEach((r) => {
    if (!r.desde) return;
    const desde = new Date(r.desde + 'T00:00:00');
    const hasta = r.hasta ? new Date(r.hasta + 'T00:00:00') : hoy;
    const a = desde > inicioMes ? desde : inicioMes;
    const b = hasta < hoy ? hasta : hoy;
    if (b >= a) dias += Math.round((b - a) / 86400000) + 1;
  });
  return dias;
}

function activarAfiliacion() {
  $$('.afil-plan').forEach((sel) => sel.addEventListener('change', async () => {
    const aviso = $('#afilAviso');
    const id = sel.dataset.agenteId;
    const previo = AFILIACION.filas.find((f) => f.id === id);
    if (!window.sbClient) { aviso.innerHTML = '<p class="imp-error">Sin conexión.</p>'; return; }
    sel.disabled = true;
    try {
      const { error } = await sbClient.from('agentes').update({ plan: sel.value }).eq('id', id);
      if (error) throw error;
      if (previo) previo.plan = sel.value;
      aviso.innerHTML = `<p class="imp-ok"><i class="fas fa-circle-check"></i>
        Plan actualizado para ${esc(previo ? previo.nombre : 'el agente')}.</p>`;
    } catch (e) {
      if (previo) sel.value = previo.plan || 'beta';
      aviso.innerHTML = `<p class="imp-error">No se pudo guardar: ${esc(e.message || 'error')}</p>`;
    } finally {
      sel.disabled = false;
    }
  }));
}

/* ===========================================================================
   25. Alta de agente

   Crear la cuenta de acceso necesita una llave de servidor que jamás debe
   viajar al navegador, así que eso no se puede hacer desde aquí. Lo que sí se
   puede —y es casi todo— es dejar la ficha completa: la fila en `usuarios`, la
   de `agentes` y sus ramos. Después se crea el acceso y se vincula, igual que
   se hizo con la cuenta del propio Director.

   El paso que falta se explica en pantalla al terminar, con el correo ya
   escrito, en vez de dejar al Director adivinando por qué su agente no entra.
   =========================================================================== */

const slugify = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);

function abrirAltaAgente() {
  const viejo = $('#modalAlta');
  if (viejo) viejo.remove();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modalAlta">
      <div class="modal modal-ancho">
        <div class="modal-header">
          <h3 class="modal-title">Agregar agente</h3>
          <button class="modal-close" onclick="closeModal('modalAlta')"><i class="fas fa-times"></i></button>
        </div>
        <div class="form-group">
          <label class="form-label" for="altaNombre">Nombre completo *</label>
          <input class="form-input" id="altaNombre" autocomplete="off" />
        </div>
        <div class="imp-mapeo">
          <div class="form-group">
            <label class="form-label" for="altaCorreo">Correo *</label>
            <input class="form-input" id="altaCorreo" type="email" autocomplete="off" />
            <p class="modal-texto imp-nota">Será también su usuario para entrar.</p>
          </div>
          <div class="form-group">
            <label class="form-label" for="altaWa">WhatsApp</label>
            <input class="form-input" id="altaWa" placeholder="+52..." />
          </div>
          <div class="form-group">
            <label class="form-label" for="altaCedula">Cédula CNSF</label>
            <input class="form-input" id="altaCedula" placeholder="A1-000000" />
          </div>
          <div class="form-group">
            <label class="form-label" for="altaZona">Zona</label>
            <input class="form-input" id="altaZona" list="altaZonas" />
            <datalist id="altaZonas">
              ${(CONFIG.ZONAS || []).map((z) => `<option value="${esc(z)}"></option>`).join('')}
            </datalist>
          </div>
          <div class="form-group">
            <label class="form-label" for="altaExp">Años de experiencia</label>
            <input class="form-input" id="altaExp" type="number" min="0" max="60" value="0" />
          </div>
          <div class="form-group">
            <label class="form-label" for="altaPlan">Plan</label>
            <select class="form-input" id="altaPlan">
              ${PLANES.map((p) => `<option value="${p.clave}">${p.txt}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Ramos que maneja</label>
          <div class="act-chips" id="altaRamos">
            ${Object.entries(RAMOS).map(([k, v]) =>
              `<button type="button" class="chip-tipo" data-ramo="${k}">${esc(v.label)}</button>`).join('')}
          </div>
        </div>
        <div class="modal-acciones">
          <button class="btn btn-ghost btn-sm" onclick="closeModal('modalAlta')">Cancelar</button>
          <button class="btn btn-acento btn-sm" id="altaGuardar">
            <i class="fas fa-user-plus"></i> Crear agente
          </button>
        </div>
        <div id="altaAviso"></div>
      </div>
    </div>`);

  $$('#altaRamos .chip-tipo').forEach((c) => c.addEventListener('click', () => c.classList.toggle('activo')));
  $('#altaGuardar').addEventListener('click', guardarAltaAgente);
  openModal('modalAlta');
  $('#altaNombre').focus();
}

async function guardarAltaAgente() {
  const aviso = $('#altaAviso');
  const fallar = (m) => { aviso.innerHTML = `<p class="imp-error">${esc(m)}</p>`; };
  const nombre = $('#altaNombre').value.trim();
  const correo = $('#altaCorreo').value.trim();

  if (!nombre) return fallar('El nombre es obligatorio.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return fallar('Escribe un correo válido.');
  if (!window.sbClient || !MI_USUARIO_ID) return fallar('Sin sesión con la base.');

  const ramos = $$('#altaRamos .chip-tipo.activo').map((c) => c.dataset.ramo);
  const btn = $('#altaGuardar');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Creando…';
  aviso.innerHTML = '';

  let usuarioId = null;
  try {
    // 1 · la persona
    const { data: u, error: eU } = await sbClient.from('usuarios').insert({
      nombre, email: correo, telefono: $('#altaWa').value.trim() || null,
      rol: 'agente', director_id: MI_USUARIO_ID,
    }).select('id').single();
    if (eU) throw eU;
    usuarioId = u.id;

    // 2 · su ficha pública. El slug se hace único a mano porque la columna
    //     lleva `unique` y dos "Juan Pérez" tumbarían el alta.
    let slug = slugify(nombre);
    if (AGENTES.some((a) => a.slug === slug)) slug = `${slug}-${String(Date.now()).slice(-4)}`;

    const { data: ag, error: eA } = await sbClient.from('agentes').insert({
      slug, usuario_id: usuarioId, director_id: MI_USUARIO_ID,
      nombre, cedula: $('#altaCedula').value.trim() || null,
      zona: $('#altaZona').value.trim() || null,
      ciudad: CONFIG.CIUDAD,
      anios_experiencia: Number($('#altaExp').value) || 0,
      plan: $('#altaPlan').value,
      // Entra oculto: sin foto ni descripción, publicarlo de inmediato deja una
      // ficha vacía en el sitio. El Director lo muestra cuando esté completa.
      hidden: true, activo: true, disponible: false, verificado: false,
    }).select('id').single();
    if (eA) throw eA;

    if (ramos.length) {
      const { error: eR } = await sbClient.from('ramos_agente')
        .insert(ramos.map((r) => ({ agente_id: ag.id, ramo: r })));
      if (eR) throw eR;
    }

    await cargarAgentes();
    aviso.innerHTML = `
      <p class="imp-ok"><i class="fas fa-circle-check"></i>
        <b>${esc(nombre)}</b> quedó dado de alta y <b>oculto</b> del sitio
        público, para que no aparezca con la ficha vacía.</p>
      <div class="alta-pasos">
        <p class="modal-texto"><b>Falta un paso que no se puede hacer desde aquí:</b>
          crear su acceso. Requiere una llave de servidor que no debe viajar al
          navegador, así que se hace desde el panel de administración de la base:</p>
        <ol class="imp-lista">
          <li>Crea el usuario con el correo <b>${esc(correo)}</b> y una contraseña temporal.</li>
          <li>Marca la opción de confirmar el correo automáticamente.</li>
          <li>Corre esto para enlazarlo con su ficha:</li>
        </ol>
        <pre class="alta-sql">update public.usuarios
   set auth_user_id = (select id from auth.users where email = '${esc(correo)}')
 where id = '${esc(usuarioId)}';</pre>
        <button class="btn btn-ghost btn-sm" onclick="copiarSQLAlta(this)">
          <i class="fas fa-copy"></i> Copiar
        </button>
      </div>`;
    btn.remove();
    repintarAgentes();
  } catch (e) {
    // Si la ficha falló después de crear la persona, queda una fila suelta que
    // el Director no ve por ningún lado. Se limpia para no dejar basura.
    if (usuarioId) { try { await sbClient.from('usuarios').delete().eq('id', usuarioId); } catch (x) { /* queda huérfana */ } }
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-user-plus"></i> Crear agente';
    fallar(e.message && e.message.includes('duplicate')
      ? 'Ya hay alguien con ese correo o ese identificador.'
      : (e.message || 'No se pudo crear.'));
  }
}

function copiarSQLAlta(btn) {
  const sql = btn.parentElement.querySelector('.alta-sql').textContent;
  navigator.clipboard.writeText(sql)
    .then(() => { btn.innerHTML = '<i class="fas fa-check"></i> Copiado'; })
    .catch(() => showToast('No se pudo copiar. Selecciónalo a mano.'));
}

/* ===========================================================================
   26. Sesión visible desde el sitio público

   Desde el panel se puede volver al inicio con el logo, y la sesión sigue
   abierta — vive en localStorage, navegar no la toca. El problema era el
   regreso: el botón de cuenta abría el formulario de acceso aunque ya
   estuvieras dentro, y parecía que te habían sacado.

   Aquí se reapunta ese botón al panel que te toca por rol. Es solo comodidad:
   quien de verdad protege los paneles es `guardPanel()` y, detrás, el RLS.
   =========================================================================== */
async function reflejarSesionEnPublico() {
  // En los paneles no aplica: ahí el botón es "Salir".
  if (!window.sbClient || $('#pdMain') || $('#paMain')) return;

  // El botón de la barra y el de "Cuenta" del menú inferior llevan el onclick
  // en línea en las 9 páginas públicas. Se buscan por ese atributo en vez de
  // marcar cada archivo a mano; se descarta la X del propio modal, que también
  // lo menciona.
  const accesos = $$('.login-key, [onclick*="loginModal"]')
    .filter((el) => !/closeModal/.test(el.getAttribute('onclick') || ''));
  if (!accesos.length) return;

  try {
    const { data: s } = await sbClient.auth.getSession();
    if (!s || !s.session) return;

    const { data: usuario } = await sbClient
      .from('usuarios').select('rol, nombre, activo')
      .eq('auth_user_id', s.session.user.id).maybeSingle();
    if (!usuario || !usuario.activo) return;

    const destino = RUTA_INICIO[usuario.rol] || 'index.html';
    const etiqueta = `Volver a mi panel (${esc(usuario.nombre || '')})`.trim();

    accesos.forEach((el) => {
      // Sustituye el onclick en línea que abre el modal de acceso.
      el.onclick = (ev) => { ev.preventDefault(); location.href = destino; };
      el.setAttribute('title', etiqueta);
      el.setAttribute('aria-label', etiqueta);
      el.classList.add('con-sesion');
      const icono = el.querySelector('i');
      if (icono) icono.className = 'fas fa-gauge-high';
      const texto = el.querySelector('span');
      if (texto) texto.textContent = 'Mi panel';
    });
  } catch (e) {
    // Sin sesión legible se deja el botón como estaba: pedir acceso.
    console.warn('No se pudo leer la sesión:', e.message);
  }
}

/* ===========================================================================
   27. Panel del Agente — datos reales

   Mismo trabajo que se hizo del lado del Director: el panel leía `CITAS_DEMO`,
   un arreglo escrito a mano, y ningún formulario guardaba. El RLS ya filtra
   todo a lo propio, así que ninguna consulta necesita pasar el id del agente.
   =========================================================================== */

let MIS_CITAS = [];
let MI_AGENDA = [];
let MIS_RESENAS = [];
let DATOS_REALES_AGENTE = false;

async function cargarDatosAgente(sesion) {
  if (!window.sbClient || (sesion && sesion.demo) || !YO_AGENTE || !YO_AGENTE.id) return;
  const desde = hoyISO();
  try {
    const [citas, disp, resenas] = await Promise.all([
      sbClient.from('citas')
        .select('id, cliente_nombre, cliente_whatsapp, modalidad, lugar, ramo_interes, fecha, hora, estado, mensaje, contexto_ia, urgencia_ia')
        .order('fecha', { ascending: false }),
      sbClient.from('disponibilidad')
        .select('id, fecha, hora_ini, disponible')
        .gte('fecha', desde),
      // El RLS deja al agente ver las de su equipo; se filtran a las suyas.
      sbClient.from('resenas')
        .select('id, agente_id, autor, calificacion, texto, aprobada, rechazada, created_at')
        .eq('agente_id', YO_AGENTE.id)
        .order('created_at', { ascending: false }),
    ]);
    if (citas.error)   throw citas.error;
    if (disp.error)    throw disp.error;
    if (resenas.error) throw resenas.error;

    MIS_CITAS = (citas.data || []).map((c) => ({
      id: c.id, cliente: c.cliente_nombre, wa: c.cliente_whatsapp,
      modalidad: c.modalidad, lugar: c.lugar, ramo: c.ramo_interes,
      fecha: String(c.fecha).slice(0, 10), hora: String(c.hora || '').slice(0, 5),
      estado: c.estado, mensaje: c.mensaje || '',
      contexto: c.contexto_ia || '', urgencia: c.urgencia_ia || '',
      agente: YO_AGENTE.slug,
    }));
    MI_AGENDA = disp.data || [];
    MIS_RESENAS = resenas.data || [];
    DATOS_REALES_AGENTE = true;
  } catch (e) {
    console.warn('No se pudo leer la agenda del agente:', e.message);
  }
}

/* Con base conectada, lo real; sin ella, el respaldo demo para poder navegar. */
const misCitasDeHoy = () => DATOS_REALES_AGENTE
  ? MIS_CITAS
  : CITAS_DEMO.filter((c) => c.agente === (YO_AGENTE || {}).slug);

/* ── Confirmar y cancelar ────────────────────────────────────────────────── */
async function cambiarEstadoCita(id, estado, boton) {
  if (!window.sbClient || !DATOS_REALES_AGENTE) { showToast('En modo demostración no se guarda.'); return; }
  const fila = boton.closest('.cita-item, li');
  boton.disabled = true;
  try {
    const { error } = await sbClient.from('citas').update({ estado }).eq('id', id);
    if (error) throw error;
    const c = MIS_CITAS.find((x) => x.id === id);
    if (c) c.estado = estado;
    // Se repinta la sección en la que está, no siempre «Mis citas»: desde
    // «Mi día» lo sacaba de la pantalla sin mover el menú.
    const actual = ($('.admin-nav-item.activo[data-sec]') || {}).dataset;
    const sec = actual && SECCIONES_AGENTE[actual.sec] ? actual.sec : 'citas';
    const main = $('#paMain');
    if (main) { main.innerHTML = SECCIONES_AGENTE[sec](); activarPanelAgente(sec); }
    showToast({
      confirmada: 'Cita confirmada. El cliente ya cuenta contigo.',
      cancelada:  'Cita cancelada.',
      completada: 'Marcada como atendida.',
      no_asistio: 'Marcada como que no llegó.',
    }[estado] || 'Actualizada.');
  } catch (e) {
    boton.disabled = false;
    if (fila) fila.style.opacity = '1';
    showToast('No se pudo guardar: ' + (e.message || 'error'));
  }
}

/* ── Toggle de disponibilidad ────────────────────────────────────────────── */
async function guardarDisponible(valor) {
  if (!window.sbClient || !YO_AGENTE || !YO_AGENTE.id || !DATOS_REALES_AGENTE) return true;
  try {
    // `disponible` no está en la lista de campos protegidos del trigger, así
    // que el agente sí puede moverlo — es justo lo que más toca en el día.
    const { error } = await sbClient.from('agentes')
      .update({ disponible: valor }).eq('id', YO_AGENTE.id);
    if (error) throw error;
    YO_AGENTE.disponible = valor;
    return true;
  } catch (e) {
    showToast('No se pudo cambiar tu disponibilidad: ' + (e.message || 'error'));
    return false;
  }
}

/* ── Agenda semanal ──────────────────────────────────────────────────────── */
const HORAS_AGENDA = ['09:00', '10:00', '11:00', '12:00', '13:00', '16:00', '17:00', '18:00'];
let SEMANA_OFFSET = 0;   // 0 = esta semana

/* Lunes a sábado de la semana pedida. El domingo se deja fuera a propósito:
   no aparecía en la rejilla original y nadie pidió abrirlo. */
function diasDeLaSemana(offset) {
  const hoy = new Date();
  const lunes = new Date(hoy);
  // getDay(): 0 es domingo. Se recula al lunes de esta semana.
  lunes.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7) + offset * 7);
  const nombres = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  return nombres.map((dia, i) => {
    const d = new Date(lunes);
    d.setDate(lunes.getDate() + i);
    return { dia, num: d.getDate(), iso: fechaISO(d) };
  });
}

function rotuloSemana(dias) {
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const a = new Date(dias[0].iso + 'T00:00:00');
  const b = new Date(dias[dias.length - 1].iso + 'T00:00:00');
  return a.getMonth() === b.getMonth()
    ? `${a.getDate()} – ${b.getDate()} de ${MES[a.getMonth()]}`
    : `${a.getDate()} ${MES[a.getMonth()]} – ${b.getDate()} ${MES[b.getMonth()]}`;
}

function activarAgenda() {
  const repintar = () => {
    const main = $('#paMain');
    if (!main) return;
    main.innerHTML = SECCIONES_AGENTE.agenda();
    activarAgenda();
  };

  $$('[data-semana]').forEach((b) => b.addEventListener('click', () => {
    SEMANA_OFFSET = Math.max(0, SEMANA_OFFSET + Number(b.dataset.semana));
    repintar();
  }));

  $$('.semana-celda:not([disabled])').forEach((c) => c.addEventListener('click', async () => {
    const { fecha, hora } = c.dataset;
    const abrir = !c.classList.contains('abierto');
    // Las dos clases se manejan juntas: `abierto` pinta el relleno naranja y
    // `cerrado` dibuja la X. Alternando solo la primera, una casilla recién
    // cerrada se quedaba sin ninguna y no mostraba la X.
    const pintar = (estaAbierta) => {
      c.classList.toggle('abierto', estaAbierta);
      c.classList.toggle('cerrado', !estaAbierta);
      c.title = estaAbierta ? 'Abierto — toca para cerrar' : 'Cerrado — toca para abrir';
    };
    // Se pinta primero: la rejilla se toca muchas veces seguidas y esperar al
    // servidor en cada casilla la haría sentir trabada.
    pintar(abrir);
    if (!(await guardarFranja(fecha, hora, abrir))) pintar(!abrir);
  }));

  const btn = $('#paBloquear');
  if (btn) btn.addEventListener('click', async () => {
    const aviso = $('#paAgendaAviso');
    const fecha = $('#paBloqueo').value;
    if (!fecha) { showToast('Elige la fecha que quieres bloquear.'); return; }
    btn.disabled = true;
    const ok = await Promise.all(HORAS_AGENDA.map((h) => guardarFranja(fecha, h, false)));
    btn.disabled = false;
    if (ok.every(Boolean)) {
      showToast('Día bloqueado. No vas a recibir citas ese día.');
      repintar();
    } else if (aviso) {
      aviso.innerHTML = '<p class="imp-error">Algunos horarios no se pudieron cerrar.</p>';
    }
  });
}

/* Un upsert por franja. La tabla tiene unique(agente_id, fecha, hora_ini), que
   es justo la llave de conflicto: tocar dos veces la misma casilla actualiza
   la fila en vez de crear una segunda. */
async function guardarFranja(fecha, hora, disponible) {
  if (!window.sbClient || !DATOS_REALES_AGENTE || !YO_AGENTE || !YO_AGENTE.id) {
    showToast('En modo demostración no se guarda.');
    return false;
  }
  try {
    const { error } = await sbClient.from('disponibilidad').upsert({
      agente_id: YO_AGENTE.id, fecha, hora_ini: hora,
      hora_fin: sumarUnaHora(hora), disponible,
    }, { onConflict: 'agente_id,fecha,hora_ini' });
    if (error) throw error;
    const i = MI_AGENDA.findIndex((d) => d.fecha === fecha && String(d.hora_ini).slice(0, 5) === hora);
    if (i >= 0) MI_AGENDA[i].disponible = disponible;
    else MI_AGENDA.push({ fecha, hora_ini: hora, disponible });
    return true;
  } catch (e) {
    showToast('No se pudo guardar ese horario: ' + (e.message || 'error'));
    return false;
  }
}

/* `hora_fin > hora_ini` es un CHECK de la tabla, así que no puede quedar igual. */
const sumarUnaHora = (h) => String(Number(h.slice(0, 2)) + 1).padStart(2, '0') + ':' + h.slice(3);

/* ── Guardar el perfil ───────────────────────────────────────────────────────
   El trigger `trg_agente_campos_protegidos` revierte nombre, cédula, estado y
   plan aunque se manden. Eso está bien y no hay que rodearlo: por eso esos
   campos salen en pantalla como solo lectura y ni siquiera se envían.        */
function activarPerfilAgente() {
  const btn = $('#paGuardarPerfil');
  if (!btn) return;

  // El check pinta su etiqueta; sin esto el recuadro no cambia hasta repintar.
  $$('.check-ramo input').forEach((i) => i.addEventListener('change', () =>
    i.closest('.check-ramo').classList.toggle('activo', i.checked)));

  btn.addEventListener('click', async () => {
    const aviso = $('#paPerfilAviso');
    if (!window.sbClient || !DATOS_REALES_AGENTE || !YO_AGENTE || !YO_AGENTE.id) {
      aviso.innerHTML = '<p class="imp-error">En modo demostración no se guarda.</p>';
      return;
    }
    const ramos = $$('.check-ramo input[data-ramo]:checked').map((i) => i.dataset.ramo);
    const modalidades = $$('.check-ramo input[data-modalidad]:checked').map((i) => i.dataset.modalidad);
    if (!ramos.length) {
      aviso.innerHTML = '<p class="imp-error">Elige al menos un ramo, o no vas a aparecer en ninguna búsqueda.</p>';
      return;
    }

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…';
    aviso.innerHTML = '';
    try {
      const parche = {
        titulo: $('#pfTitulo').value.trim() || null,
        descripcion: $('#pfDesc').value.trim() || null,
        zona: $('#pfZona').value.trim() || null,
        whatsapp: $('#pfWa').value.replace(/[^\d+]/g, '') || null,
        modalidades,
      };
      const { error } = await sbClient.from('agentes').update(parche).eq('id', YO_AGENTE.id);
      if (error) throw error;

      // Los ramos viven en su propia tabla. Se reemplazan en bloque: calcular
      // altas y bajas por separado no aporta nada y deja más formas de fallar.
      const { error: eDel } = await sbClient.from('ramos_agente').delete().eq('agente_id', YO_AGENTE.id);
      if (eDel) throw eDel;
      if (ramos.length) {
        const { error: eIns } = await sbClient.from('ramos_agente')
          .insert(ramos.map((r) => ({ agente_id: YO_AGENTE.id, ramo: r })));
        if (eIns) throw eIns;
      }

      Object.assign(YO_AGENTE, parche, { ramos });
      await cargarAgentes();
      aviso.innerHTML = `<p class="imp-ok"><i class="fas fa-circle-check"></i>
        Guardado. Así te va a ver quien entre a
        <a href="perfil.html?a=${esc(YO_AGENTE.slug)}" target="_blank" rel="noopener">tu perfil</a>.</p>`;
    } catch (e) {
      aviso.innerHTML = `<p class="imp-error">No se pudo guardar: ${esc(e.message || 'error')}</p>`;
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-floppy-disk"></i> Guardar cambios';
    }
  });
}

/* Un solo punto para enganchar lo que cada sección del agente necesita. */
function activarPanelAgente(sec) {
  if (sec === 'estadisticas') buildGraficasAgente();
  if (sec === 'agenda')    activarAgenda();
  if (sec === 'perfil')    activarPerfilAgente();
  // «Mi día» también pinta las próximas citas con Confirmar, Cancelar y «Ya
  // la atendí». Solo se enganchaban en «Mis citas»: en «Mi día» se veían
  // y no hacían nada.
  if (sec === 'citas' || sec === 'inicio') activarCitasAgente();
  if (sec === 'clientes')  activarClientes();
  if (sec === 'actividad') activarActividad();
  if (sec === 'cartera')   activarTabsCartera();
  if (sec === 'config')    activarConfig();
}

function activarCitasAgente() {
  $$('.tabs-bar .tab-btn').forEach((b) => b.addEventListener('click', () => {
    $$('.tabs-bar .tab-btn').forEach((x) => x.classList.toggle('activo', x === b));
    $$('.tab-panel').forEach((p) => p.classList.toggle('activo', p.id === 'tab-' + b.dataset.tab));
  }));
  $$('[data-cita-estado]').forEach((b) => b.addEventListener('click', () =>
    cambiarEstadoCita(b.dataset.citaId, b.dataset.citaEstado, b)));
}

/* ===========================================================================
   28. Mis resultados (panel del Agente)

   El equivalente del dashboard del Director, pero de lo propio. Todo sale de
   `MIS_CITAS`, `MIS_RESENAS` y `CARTERA`, o sea de la base.

   Lo que NO se grafica, a propósito: cuántas citas se volvieron cliente. El
   dato existiría en `clientes.cita_origen_id`, pero hoy nadie lo llena, así que
   cualquier número ahí sería inventado. Está anotado en docs/pendientes.md.
   =========================================================================== */

const GRAFICAS_AG = [];

SECCIONES_AGENTE.estadisticas = function () {
  // Hacen falta las dos: la cartera para prima y vencimientos, los clientes
  // para saber qué citas se convirtieron. Se piden juntas y se repinta al
  // llegar, en vez de mostrar la sección a medias.
  if (!CARTERA.cargado || !CLIENTES.cargado) {
    Promise.all([
      CARTERA.cargado ? null : cargarCartera(),
      CLIENTES.cargado ? null : cargarClientes(),
    ]).then(() => {
      const m = $('#paMain');
      if (m) { m.innerHTML = SECCIONES_AGENTE.estadisticas(); activarPanelAgente('estadisticas'); }
    });
    return '<p class="admin-vacio"><i class="fas fa-spinner fa-spin"></i> Cargando tus números…</p>';
  }

  const citas = misCitasDeHoy();
  const mes = hoyISO().slice(0, 7);
  const delMes = citas.filter((c) => c.fecha.slice(0, 7) === mes);

  // Tasa de cierre solo sobre las citas ya RESUELTAS. Meter las pendientes en
  // el denominador castiga al agente por citas que todavía no ha atendido.
  const resueltas = citas.filter((c) => ['completada', 'cancelada', 'no_asistio'].includes(c.estado));
  const cerradas = resueltas.filter((c) => c.estado === 'completada').length;
  const tasa = resueltas.length ? Math.round(cerradas / resueltas.length * 100) : null;

  const vivas = CARTERA.polizas.filter((p) => p.estatus === 'activa' || p.estatus === 'por_vencer');
  const prima = vivas.reduce((s, p) => s + Number(p.prima_anual || 0), 0);
  const comision = vivas.reduce((s, p) =>
    s + (p.comision_estimada !== undefined && p.comision_estimada !== null
      ? Number(p.comision_estimada)
      : Number(p.prima_anual || 0) * Number(p.comision_pct || 0) / 100), 0);

  const publicadas = DATOS_REALES_AGENTE ? MIS_RESENAS.filter((r) => r.aprobada) : [];

  // Conversión de cita a cliente. Sale de `clientes.cita_origen_id`, que se
  // llena al registrar un cliente desde una cita atendida. El denominador son
  // las citas COMPLETADAS: una que se canceló nunca tuvo oportunidad de
  // convertir, y meterla castigaría al agente por algo que no dependió de él.
  const atendidas = citas.filter((c) => c.estado === 'completada');
  const conCliente = CLIENTES.cargado
    ? new Set(CLIENTES.filas.map((c) => c.cita_origen_id).filter(Boolean))
    : null;
  const convertidas = conCliente
    ? atendidas.filter((c) => conCliente.has(c.id)).length : null;
  const conversion = (convertidas !== null && atendidas.length)
    ? Math.round(convertidas / atendidas.length * 100) : null;

  return `
    <h1 class="admin-page-title">Mis resultados</h1>
    <p class="admin-page-sub">Cómo vas, con tus números reales</p>

    <div class="kpi-grid">
      ${kpi('fa-calendar-check', 'Citas este mes', delMes.length,
            `${citas.filter((c) => c.estado === 'pendiente').length} por confirmar`)}
      ${kpi('fa-bullseye', 'Citas que cerraste',
            tasa === null ? '—' : tasa + '%',
            tasa === null ? 'aún sin citas resueltas' : `${cerradas} de ${resueltas.length} atendidas`)}
      ${kpi('fa-handshake', 'Citas que se volvieron cliente',
            conversion === null ? '—' : conversion + '%',
            conCliente === null ? 'abre Mis clientes para calcularlo'
              : atendidas.length ? `${convertidas} de ${atendidas.length} atendidas`
              : 'aún sin citas atendidas')}
      ${kpi('fa-file-contract', 'Pólizas vigentes', vivas.length, `${CARTERA.polizas.length} en total`)}
      ${kpi('fa-coins', 'Prima bajo gestión', money(prima), 'anual, de las vigentes')}
      ${kpi('fa-hand-holding-dollar', 'Tu comisión', money(comision), 'estimada sobre esa prima')}
      ${kpi('fa-star', 'Tu calificación',
            Number(YO_AGENTE.calificacion || 0).toFixed(1),
            `${publicadas.length} reseña${publicadas.length === 1 ? '' : 's'} publicada${publicadas.length === 1 ? '' : 's'}`)}
    </div>

    <div class="graficas-grid">
      <section class="admin-card grafica-card">
        <h2>Tus citas por mes</h2>
        <p class="grafica-sub">Últimos 6 meses</p>
        <div class="grafica-lienzo"><canvas id="agCitasMes"></canvas></div>
      </section>

      <section class="admin-card grafica-card">
        <h2>En qué acabaron</h2>
        <p class="grafica-sub">Todas tus citas</p>
        <div class="grafica-lienzo"><canvas id="agEstados"></canvas></div>
      </section>

      <section class="admin-card grafica-card">
        <h2>De dónde viene tu cartera</h2>
        <p class="grafica-sub">Prima anual por ramo</p>
        <div class="grafica-lienzo"><canvas id="agRamos"></canvas></div>
      </section>

      <section class="admin-card grafica-card">
        <h2>Lo que tienes por renovar</h2>
        <p class="grafica-sub">Prima que vence en los próximos 6 meses</p>
        <div class="grafica-lienzo"><canvas id="agVencen"></canvas></div>
      </section>
    </div>

    <p class="admin-nota"><i class="fas fa-circle-info"></i>
      «Citas que cerraste» cuenta solo las ya atendidas: las que están por
      confirmar no cuentan en contra. La comisión es una estimación sobre la
      prima anual con el porcentaje de cada póliza, no lo ya cobrado.
      «Lo que tienes por renovar» es el trabajo que ya tienes ganado si le das
      seguimiento a tiempo.</p>

    <p class="admin-nota"><i class="fas fa-handshake"></i>
      <b>«Citas que se volvieron cliente»</b> se llena cuando registras a alguien
      desde una cita atendida —el botón «Registrar como cliente»—. Es el número
      que dice si las citas que te llegan realmente se convierten en negocio, así
      que vale la pena registrarlos desde ahí y no como cliente suelto.</p>`;
};

function buildGraficasAgente() {
  while (GRAFICAS_AG.length) { try { GRAFICAS_AG.pop().destroy(); } catch (e) { /* ya no existía */ } }

  const lienzos = ['agCitasMes', 'agEstados', 'agRamos', 'agVencen'].map((id) => $('#' + id));
  if (!lienzos[0]) return;

  if (typeof Chart === 'undefined') {
    lienzos.forEach((c) => c && c.parentElement.replaceChildren(
      Object.assign(document.createElement('p'), {
        className: 'admin-vacio',
        textContent: 'No se pudo cargar Chart.js. Revisa la conexión.',
      })));
    return;
  }

  const azul    = tokenColor('--vaxti-azul', '#00224f');
  const naranja = tokenColor('--vaxti-naranja', '#fe6031');
  const tinta   = tokenColor('--t2', '#5a6478');
  const citas   = misCitasDeHoy();
  const vivas   = CARTERA.polizas.filter((p) => p.estatus === 'activa' || p.estatus === 'por_vencer');

  const vacio = (canvas, msg) => canvas.parentElement.replaceChildren(
    Object.assign(document.createElement('p'), { className: 'admin-vacio', textContent: msg }));

  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  /* 1 · citas por mes, con los meses en cero incluidos */
  const hoy = new Date();
  const meses = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    meses.push({ clave: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, txt: MES[d.getMonth()] });
  }
  GRAFICAS_AG.push(new Chart(lienzos[0], {
    type: 'line',
    data: {
      labels: meses.map((m) => m.txt),
      datasets: [{
        data: meses.map((m) => citas.filter((c) => c.fecha.slice(0, 7) === m.clave).length),
        borderColor: naranja, backgroundColor: 'rgba(254,96,49,.10)',
        fill: true, tension: .35, pointBackgroundColor: naranja, pointRadius: 4,
      }],
    },
    options: ejesSobrios(tinta),
  }));

  /* 2 · en qué acabaron */
  const porEstado = {};
  citas.forEach((c) => { porEstado[c.estado] = (porEstado[c.estado] || 0) + 1; });
  const estados = Object.keys(porEstado);
  if (!estados.length) vacio(lienzos[1], 'Todavía no tienes citas.');
  else GRAFICAS_AG.push(new Chart(lienzos[1], {
    type: 'doughnut',
    data: {
      labels: estados.map((e) => (ETIQUETA_ESTADO[e] || { txt: e }).txt),
      datasets: [{
        data: estados.map((e) => porEstado[e]),
        backgroundColor: [naranja, azul, '#4caf82', '#8892a4', '#e05252'],
        borderWidth: 0,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '62%',
      plugins: { legend: { position: 'bottom', labels: { color: tinta, font: { size: 11 }, boxWidth: 12 } } },
    },
  }));

  /* 3 · prima por ramo. Se grafica dinero y no número de pólizas: tres pólizas
         de auto pueden valer menos que una empresarial. */
  const porRamo = {};
  vivas.forEach((p) => {
    porRamo[p.ramo] = (porRamo[p.ramo] || 0) + Number(p.prima_anual || 0);
  });
  const ramos = Object.keys(porRamo).sort((a, b) => porRamo[b] - porRamo[a]);
  if (!ramos.length) vacio(lienzos[2], 'Sin pólizas todavía. Cárgalas en Mi cartera.');
  else GRAFICAS_AG.push(new Chart(lienzos[2], {
    type: 'bar',
    data: {
      labels: ramos.map((r) => (RAMOS[r] || {}).label || r),
      datasets: [{ data: ramos.map((r) => porRamo[r]), backgroundColor: azul, borderRadius: 4, barThickness: 18 }],
    },
    options: { ...ejesSobrios(tinta), indexAxis: 'y' },
  }));

  /* 4 · vencimientos de los próximos 6 meses, en dinero */
  const proximos = [];
  for (let i = 0; i < 6; i++) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() + i, 1);
    proximos.push({ clave: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, txt: MES[d.getMonth()] });
  }
  const montos = proximos.map((m) => vivas
    .filter((p) => String(p.fecha_vencimiento || '').slice(0, 7) === m.clave)
    .reduce((s, p) => s + Number(p.prima_anual || 0), 0));
  if (!montos.some((x) => x > 0)) vacio(lienzos[3], 'Nada vence en los próximos 6 meses.');
  else GRAFICAS_AG.push(new Chart(lienzos[3], {
    type: 'bar',
    data: {
      labels: proximos.map((m) => m.txt),
      datasets: [{ data: montos, backgroundColor: naranja, borderRadius: 4 }],
    },
    options: ejesSobrios(tinta),
  }));
}

/* ===========================================================================
   29. Disponibilidad real en el sitio público

   El calendario del perfil generaba los próximos 10 días con una regla escrita
   a mano («sábado con agenda reducida») e ignoraba por completo la tabla
   `disponibilidad`. El agente podía cerrar toda su semana en el panel y el
   cliente le seguía agendando igual: las dos mitades funcionaban por separado.

   Contrato de la tabla: una fila = una hora, `hora_fin` = `hora_ini` + 1h.
   Ver db/99_seed_demo.sql, que siembra con esa misma forma.
   =========================================================================== */

/* Franjas abiertas del agente del perfil, por fecha: { '2026-08-03': ['09:00', …] } */
let AGENDA_PERFIL = null;   // null = no se pudo consultar todavía

async function cargarAgendaDelPerfil(agenteId) {
  AGENDA_PERFIL = null;
  if (!window.sbClient || !agenteId) return;
  try {
    const { data, error } = await sbClient
      .from('disponibilidad')
      .select('fecha, hora_ini, disponible')
      .eq('agente_id', agenteId)
      .eq('disponible', true)
      .gte('fecha', hoyISO())
      .order('fecha');
    if (error) throw error;
    const porFecha = {};
    (data || []).forEach((d) => {
      const f = String(d.fecha).slice(0, 10);
      (porFecha[f] = porFecha[f] || []).push(String(d.hora_ini).slice(0, 5));
    });
    Object.values(porFecha).forEach((hs) => hs.sort());
    AGENDA_PERFIL = porFecha;
  } catch (e) {
    // Con null, el calendario cae al comportamiento de antes en vez de dejar al
    // agente sin poder recibir citas por un error de red.
    console.warn('No se pudo leer la disponibilidad del agente:', e.message);
  }
}

const HORAS_LIBRES = (fecha) => (AGENDA_PERFIL && AGENDA_PERFIL[fecha]) || [];

/* ¿Este agente configuró su agenda? Si nunca la tocó, no se le puede castigar
   dejándolo sin citas: se muestran los días hábiles como antes. Pero si SÍ la
   configuró, se respeta al pie de la letra, incluidos los días que cerró. */
const AGENDA_CONFIGURADA = () => AGENDA_PERFIL !== null && Object.keys(AGENDA_PERFIL).length > 0;

/* ===========================================================================
   30. PWA — service worker, banner de actualización y de instalación

   El service worker se registra con ruta RELATIVA. El sitio vive en
   /asegura-demo/, así que un '/sw.js' buscaría en la raíz de github.io y no
   se registraría nunca. Con './sw.js' el scope queda en el subdirectorio,
   que es justo lo que se quiere.

   No se registra en localhost salvo por HTTPS o 127.0.0.1: durante el
   desarrollo un service worker cacheando de por medio hace perder horas
   persiguiendo cambios que ya están hechos pero no se ven.
   =========================================================================== */
function initPWA() {
  if (!('serviceWorker' in navigator)) return;

  // El registro necesita contexto seguro. GitHub Pages es HTTPS; en local,
  // localhost cuenta como seguro para el navegador.
  if (!window.isSecureContext) return;

  const registrar = () => {
    navigator.serviceWorker.register('./sw.js')
      .catch((e) => console.warn('El service worker no se registró:', e.message));
  };
  // Si `load` ya pasó, addEventListener no dispara nunca y el service worker
  // no se registraría jamás. Pasa con la página cacheada o al volver atrás.
  if (document.readyState === 'complete') registrar();
  else window.addEventListener('load', registrar, { once: true });

  // Aviso de versión nueva. El sw manda SW_UPDATED al activarse.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (!e.data || e.data.type !== 'SW_UPDATED') return;
    // Solo molesta si ya había una versión antes: en la primera visita el
    // service worker también se activa, y ahí un «hay novedades» no significa
    // nada para quien acaba de entrar.
    if (!localStorage.getItem('vaxtiSWVisto')) {
      localStorage.setItem('vaxtiSWVisto', '1');
      return;
    }
    mostrarBannerActualizacion();
  });
}

function mostrarBannerActualizacion() {
  if ($('#pwaUpdateBanner')) { $('#pwaUpdateBanner').style.display = 'flex'; return; }
  const b = document.createElement('div');
  b.className = 'pwa-update-banner';
  b.id = 'pwaUpdateBanner';
  b.style.display = 'flex';
  b.innerHTML = `<span>Hay una versión nueva del sitio</span>
                 <button type="button" id="pwaUpdateBtn">Actualizar</button>`;
  document.body.appendChild(b);
  $('#pwaUpdateBtn').addEventListener('click', () => location.reload());
}

/* Banner de instalación. Chrome/Edge en Android disparan `beforeinstallprompt`;
   iOS no lo implementa y hay que explicar el «Compartir → Agregar a inicio». */
function initInstalarPWA() {
  const banner = $('#pwaInstallBanner');
  if (!banner) return;

  const instalada = window.matchMedia('(display-mode: standalone)').matches ||
                    window.navigator.standalone === true;
  const DIAS = 7;
  const cerradoEn = Number(localStorage.getItem('vaxtiPWACerrado') || 0);
  const cerradoHaces = (Date.now() - cerradoEn) / 86400000;
  if (instalada || (cerradoEn && cerradoHaces < DIAS)) return;

  let prompt = null;
  const mostrar = () => banner.classList.add('is-visible');
  const ocultar = () => {
    banner.classList.remove('is-visible');
    localStorage.setItem('vaxtiPWACerrado', String(Date.now()));
  };

  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    prompt = ev;
    mostrar();
  });

  // iOS no dispara el evento: se enseña igual, con instrucciones.
  const esIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (esIOS) mostrar();

  const btn = $('#pwaInstallBtn');
  if (btn) {
    btn.addEventListener('click', async () => {
      if (prompt) {
        prompt.prompt();
        const r = await prompt.userChoice;
        prompt = null;
        if (r.outcome === 'accepted') ocultar();
      } else {
        showToast('Toca Compartir y elige «Agregar a inicio».');
      }
    });
  }
  const cerrar = $('#pwaDismissBtn');
  if (cerrar) cerrar.addEventListener('click', ocultar);

  window.addEventListener('appinstalled', ocultar);
}

/* ===========================================================================
   31. Apariencia — la lógica de la sección del Director

   Arrastrar y soltar sin librería: el HTML5 drag&drop nativo no funciona en
   táctil, y el Director va a usar esto desde el celular. Se implementa con
   eventos de puntero, que cubren ratón y dedo con el mismo código.
   =========================================================================== */
async function cargarApariencia() {
  HERO_EDIT = [];
  if (window.sbClient) {
    try {
      const { data, error } = await sbClient
        .from('hero_slides').select('*').order('orden', { ascending: true });
      if (error) throw error;
      HERO_EDIT = data || [];
    } catch (e) {
      console.warn('No se pudieron leer los slides:', e.message);
    }
  }
  // El orden arranca como está saliendo el sitio ahora mismo, para que el
  // Director mueva desde lo que ya ve y no desde una lista en otro orden.
  ORDEN_EDIT = AGENTES.slice();

  // «Acomodar por» ofrece criterios de cartera (prima, pólizas, seguimiento) y
  // esos datos viven en `v_resumen_agente`, que hasta ahora solo se cargaba al
  // entrar en Equipo. Sin ellos `carteraDe()` devuelve ceros, todos empatan y
  // el orden no cambiaba — pero el aviso decía «Acomodados» igual.
  if (window.sbClient && !EQUIPO.cargado) {
    try { await cargarEquipo(); } catch (e) {
      console.warn('No se pudo leer la cartera del equipo:', e.message);
    }
  }
}

/* Criterios que no significan nada sin los datos de cartera. */
const CRITERIOS_DE_CARTERA = ['prima', 'prima_asc', 'polizas', 'abandono'];

/* Cuál de los banners se está mirando en la vista previa de arriba. */
let BANNER_ACTIVO = 0;

function pintarPreviaBanner() {
  const cont = $('#aparPrevia');
  if (!cont) return;
  if (!HERO_EDIT.length) {
    cont.innerHTML = `
      <div class="apar-previa-vacia">
        <i class="fas fa-image"></i>
        <p>Aquí verás el banner mientras lo editas.</p>
      </div>`;
    return;
  }
  if (BANNER_ACTIVO >= HERO_EDIT.length) BANNER_ACTIVO = HERO_EDIT.length - 1;
  const s = HERO_EDIT[BANNER_ACTIVO];
  cont.innerHTML = `
    <div class="apar-previa-cab">
      <span class="apar-previa-tag"><i class="fas fa-eye"></i> Así se verá</span>
      ${HERO_EDIT.length > 1 ? `<div class="apar-previa-puntos">
        ${HERO_EDIT.map((b, i) => `<button class="apar-previa-punto${
          i === BANNER_ACTIVO ? ' activo' : ''}${b.activo ? '' : ' apagado'}"
          data-previa="${i}" title="${esc(b.titulo || 'Banner ' + (i + 1))}">${i + 1}</button>`).join('')}
      </div>` : ''}
      ${!s.activo ? '<span class="pill pill-off pill-sm">Apagado: no se publica</span>' : ''}
    </div>
    <div class="apar-previa-marco">
      <div class="hero-slides">${vistaPreviaBanner(s)}</div>
    </div>`;
}

function pintarSlidesHero() {
  const cont = $('#aparSlides');
  if (!cont) return;
  cont.innerHTML = HERO_EDIT.length
    ? HERO_EDIT.map((s, i) => filaSlideHero(s, i, HERO_EDIT.length)).join('')
    : `<div class="dir-vacio">
         <i class="fas fa-images"></i>
         <h3>La portada usa los banners de fábrica</h3>
         <p>Puedes empezar con los ${bannersDeFabrica().length} que ya están
            publicados y cambiarlos a tu gusto, o armar uno desde cero.
            Nada se publica hasta que guardes.</p>
         <div class="apar-vacio-btns">
           <button class="btn btn-acento btn-sm" id="aparCargarFabrica">
             <i class="fas fa-wand-magic-sparkles"></i> Empezar con los actuales</button>
           <button class="btn btn-ghost btn-sm" id="aparPrimerSlide">
             <i class="fas fa-plus"></i> Crear uno en blanco</button>
         </div>
       </div>`;
  pintarPreviaBanner();
}

/* 'lista' o 'mosaico'. En mosaico se ven las caras, que es como el Director
   reconoce a su equipo; en lista caben más de un vistazo. */
let VISTA_ORDEN = 'lista';

function pintarOrdenAgentes() {
  const ol = $('#aparOrden');
  if (!ol) return;
  ol.className = 'apar-orden' + (VISTA_ORDEN === 'mosaico' ? ' es-mosaico' : '');
  const elegidos = ORDEN_EDIT.filter((x) => x.en_portada).length;
  // Con seis ya elegidos, las casillas libres se bloquean: es más claro que
  // dejar palomear y soltar un error después.
  const lleno = elegidos >= MAX_PORTADA;

  const casilla = (a) => `
    <label class="apar-check" title="${a.en_portada ? 'Quitar de la portada' : 'Poner en la portada'}">
      <input type="checkbox" data-portada="${esc(a.id)}"
             ${a.en_portada ? 'checked' : ''}
             ${!a.en_portada && lleno ? 'disabled' : ''} />
    </label>`;

  ol.innerHTML = ORDEN_EDIT.map((a, i) => (VISTA_ORDEN === 'mosaico' ? `
    <li class="apar-ficha${a.en_portada ? ' en-portada' : ''}" draggable="false" data-id="${esc(a.id)}">
      <span class="apar-asa" title="Arrastra para mover"><i class="fas fa-grip-vertical"></i></span>
      <span class="apar-puesto">${i + 1}</span>
      ${casilla(a)}
      <img class="apar-ficha-foto" src="${esc(a.foto)}" alt="" loading="lazy" />
      <span class="apar-ficha-nombre">${esc(a.nombre)}</span>
      <span class="apar-ficha-meta">${esc(a.zona || '')} · ${Number(a.calificacion).toFixed(1)} ★</span>
      ${a.es_destacado ? '<span class="pill pill-acento pill-sm">Destacado</span>' : ''}
    </li>` : `
    <li class="apar-fila${a.en_portada ? ' en-portada' : ''}" draggable="false" data-id="${esc(a.id)}">
      <span class="apar-asa" title="Arrastra para mover"><i class="fas fa-grip-vertical"></i></span>
      <span class="apar-puesto">${i + 1}</span>
      ${casilla(a)}
      <img class="apar-foto" src="${esc(a.foto)}" alt="" loading="lazy" />
      <span class="apar-nombre">${esc(a.nombre)}
        <small>${esc(a.zona || '')} · ${Number(a.calificacion).toFixed(1)} ★</small>
      </span>
      ${a.es_destacado ? '<span class="pill pill-acento pill-sm">Destacado</span>' : ''}
    </li>`)).join('');

  pintarEstadoPortada();
}

const MAX_PORTADA = 6;

/* La casilla de arriba y el contador. El modo se DEDUCE: sin nadie elegido,
   la portada rota sola. No hay una bandera aparte que pueda contradecir a la
   lista. */
/* Bloquea o libera las casillas sin repintar la lista, y refresca el contador.
   Se llama en cada palomeo. */
function refrescarTopePortada() {
  const lleno = ORDEN_EDIT.filter((a) => a.en_portada).length >= MAX_PORTADA;
  $$('[data-portada]').forEach((c) => { c.disabled = lleno && !c.checked; });
  pintarEstadoPortada();
}

function pintarEstadoPortada() {
  const elegidos = ORDEN_EDIT.filter((a) => a.en_portada);
  const chk = $('#aparAleatorio');
  const cuenta = $('#aparCuenta');
  if (chk) chk.checked = elegidos.length === 0;
  if (cuenta) {
    cuenta.textContent = elegidos.length === 0
      ? 'Ahora mismo la portada rota sola cada hora.'
      : `${elegidos.length} de ${MAX_PORTADA} elegidos` +
        (elegidos.length >= MAX_PORTADA
          ? ' — para cambiar a alguien, quita a otro primero.' : '.');
    cuenta.classList.toggle('lleno', elegidos.length >= MAX_PORTADA);
  }
}

/* Acomoda la lista por un criterio. Es un punto de partida, no una decisión:
   deja el orden puesto y desde ahí se ajusta arrastrando. No guarda nada. */
function acomodarPor(clave) {
  const nota = $('#aparNotaOrden');
  if (!clave) { if (nota) nota.textContent = ''; return; }

  // Un criterio de cartera sin datos de cartera ordenaría ceros contra ceros:
  // la lista se quedaría igual y el aviso diría que se acomodó. Mejor decir
  // qué falta que dejar al Director mirando una lista que no se movió.
  if (CRITERIOS_DE_CARTERA.includes(clave) && !EQUIPO.filas.length) {
    if (nota) {
      nota.textContent = EQUIPO.error
        ? `No se pudieron leer los datos de cartera (${EQUIPO.error}).`
        : 'Todavía no hay pólizas registradas, así que este criterio no puede '
          + 'ordenar nada. Prueba con calificación, citas o nombre.';
    }
    showToast('Ese criterio necesita datos de cartera que aún no hay.', 'error');
    return;
  }

  if (clave === 'destacados') {
    ORDEN_EDIT.sort((a, b) => (b.es_destacado ? 1 : 0) - (a.es_destacado ? 1 : 0)
                           || Number(b.calificacion) - Number(a.calificacion));
    if (nota) nota.textContent = 'Los marcados como destacados van primero.';
  } else {
    // Se reutiliza el mismo comparador que Gestión de agentes, para que
    // «mejor calificados» signifique lo mismo en las dos pantallas.
    ordenarAgentesPanel(ORDEN_EDIT, clave);
    const o = ORDENES_PANEL.find((x) => x.clave === clave);
    if (nota) nota.textContent = o ? o.nota : '';
  }
  pintarOrdenAgentes();
  showToast('Acomodados. Ajusta a mano lo que haga falta y guarda.');
}

/* Arrastre con eventos de puntero: el mismo código sirve para ratón y dedo.
   Se mueve el elemento en la lista según sobre qué fila esté el cursor. */
function activarArrastre(ol) {
  let origen = null;

  // En lista basta con la Y; en mosaico hay varias por renglón, así que se
  // busca la tarjeta que contiene el punto en los dos ejes.
  const filaEn = (x, y) => [...ol.children].find((li) => {
    const r = li.getBoundingClientRect();
    return VISTA_ORDEN === 'mosaico'
      ? (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
      : (y >= r.top && y <= r.bottom);
  });

  ol.addEventListener('pointerdown', (e) => {
    const asa = e.target.closest('.apar-asa');
    if (!asa) return;                       // solo se arrastra desde el asa
    origen = asa.closest('.apar-fila, .apar-ficha');
    origen.classList.add('arrastrando');
    ol.setPointerCapture(e.pointerId);
    e.preventDefault();                     // sin esto el móvil hace scroll
  });

  ol.addEventListener('pointermove', (e) => {
    if (!origen) return;
    e.preventDefault();
    const destino = filaEn(e.clientX, e.clientY);
    if (!destino || destino === origen) return;
    const r = destino.getBoundingClientRect();
    // En mosaico el lado que decide es el horizontal: se suelta a la izquierda
    // o a la derecha de la tarjeta, no arriba o abajo.
    const despues = VISTA_ORDEN === 'mosaico'
      ? e.clientX > r.left + r.width / 2
      : e.clientY > r.top + r.height / 2;
    ol.insertBefore(origen, despues ? destino.nextSibling : destino);
  });

  const soltar = (e) => {
    if (!origen) return;
    origen.classList.remove('arrastrando');
    origen = null;
    try { ol.releasePointerCapture(e.pointerId); } catch (_) {}
    // La lista visual es la verdad: se reconstruye el array desde el DOM.
    const ids = [...ol.children].map((li) => li.dataset.id);
    ORDEN_EDIT = ids.map((id) => ORDEN_EDIT.find((a) => String(a.id) === id)).filter(Boolean);
    pintarOrdenAgentes();
  };
  ol.addEventListener('pointerup', soltar);
  ol.addEventListener('pointercancel', soltar);
}

function activarApariencia() {
  // ── Pestañas ──
  const tabs = $('#aparTabs');
  if (tabs) {
    tabs.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (!b) return;
      $$('#aparTabs .tab-btn').forEach((x) => x.classList.toggle('activo', x === b));
      $$('[data-panel]').forEach((p) => p.classList.toggle('oculto', p.dataset.panel !== b.dataset.tab));
    });
  }

  pintarSlidesHero();
  pintarOrdenAgentes();
  const ol = $('#aparOrden');
  if (ol) activarArrastre(ol);

  const nuevo = () => {
    HERO_EDIT.push({
      orden: HERO_EDIT.length, activo: true, fondo: 'marca',
      etiqueta: '', titulo: 'Título del banner', titulo_acento: '', texto: '',
      cta_texto: 'Ver agentes', cta_url: 'agentes.html', agente_id: null,
    });
    pintarSlidesHero();
  };

  // Delegado: las filas se repintan enteras, así que no se puede enganchar
  // cada botón por separado.
  const cont = $('#aparSlides');
  if (cont) {
    cont.addEventListener('click', (e) => {
      if (e.target.closest('#aparPrimerSlide')) { nuevo(); return; }
      if (e.target.closest('#aparCargarFabrica')) {
        HERO_EDIT = bannersDeFabrica();
        BANNER_ACTIVO = 0;
        pintarSlidesHero();
        showToast('Listos para editar. Se publican al guardar.');
        return;
      }
      const fila = e.target.closest('.apar-slide');
      if (!fila) return;
      const i = Number(fila.dataset.i);

      // Tocar la cabecera enfoca la vista previa en ese banner.
      if (e.target.closest('[data-plegar]') && !e.target.closest('.apar-slide-acciones')) {
        BANNER_ACTIVO = i; pintarPreviaBanner(); return;
      }
      const mover = e.target.closest('[data-mover]');
      if (mover) {
        const j = i + Number(mover.dataset.mover);
        if (j < 0 || j >= HERO_EDIT.length) return;
        [HERO_EDIT[i], HERO_EDIT[j]] = [HERO_EDIT[j], HERO_EDIT[i]];
        BANNER_ACTIVO = j;
        pintarSlidesHero(); return;
      }
      if (e.target.closest('[data-toggle]')) {
        HERO_EDIT[i].activo = !HERO_EDIT[i].activo;
        BANNER_ACTIVO = i; pintarSlidesHero(); return;
      }
      if (e.target.closest('[data-quitar-img]')) {
        HERO_EDIT[i].imagen_url = null;
        BANNER_ACTIVO = i; pintarSlidesHero(); return;
      }
      if (e.target.closest('[data-borrar]')) {
        if (!confirm('¿Borrar este banner de la portada?')) return;
        HERO_EDIT.splice(i, 1);
        BANNER_ACTIVO = Math.max(0, i - 1);
        pintarSlidesHero();
      }
    });

    // Cada tecleo actualiza el objeto y la vista previa; se guarda al pulsar
    // Guardar.
    cont.addEventListener('input', (e) => {
      const campo = e.target.dataset.campo;
      if (!campo) return;
      const fila = e.target.closest('.apar-slide');
      const i = Number(fila.dataset.i);
      HERO_EDIT[i][campo] = e.target.value || null;
      // El encabezado sigue al título mientras se escribe. Se toca solo ese
      // texto en vez de repintar la fila: repintar aquí haría perder el foco
      // y el cursor a media palabra.
      if (campo === 'titulo') {
        fila.querySelector('.apar-slide-head strong').textContent =
          e.target.value.trim() || 'Banner sin título';
      }
      // La vista previa sí se repinta entera: está fuera de la fila que se
      // está editando, así que el foco no se mueve.
      BANNER_ACTIVO = i;
      pintarPreviaBanner();
    });

    cont.addEventListener('change', (e) => {
      const campo = e.target.dataset.campo;
      const fila = e.target.closest('.apar-slide');
      if (!fila) return;
      const i = Number(fila.dataset.i);

      if (campo === 'fondo') {
        HERO_EDIT[i].fondo = e.target.value;
        // Se enseñan u ocultan los campos del fondo elegido sin repintar la
        // fila: repintar aquí haría perder el foco a media edición.
        const selAg = fila.querySelector('[data-solo-agente]');
        if (selAg) selAg.classList.toggle('oculto', e.target.value !== 'agente');
        const selImg = fila.querySelector('[data-solo-imagen]');
        if (selImg) selImg.classList.toggle('oculto', e.target.value !== 'imagen');
      }
      if (campo === 'agente_id') HERO_EDIT[i].agente_id = e.target.value || null;
      BANNER_ACTIVO = i;
      pintarPreviaBanner();
    });

    // Subir la imagen de fondo
    cont.addEventListener('change', (e) => {
      if (!e.target.matches('[data-subir]')) return;
      const fila = e.target.closest('.apar-slide');
      subirImagenBanner(e.target.files[0], Number(fila.dataset.i), e.target);
    });
  }

  // Cambiar de banner en la vista previa
  const previa = $('#aparPrevia');
  if (previa) {
    previa.addEventListener('click', (e) => {
      const b = e.target.closest('[data-previa]');
      if (!b) return;
      BANNER_ACTIVO = Number(b.dataset.previa);
      pintarPreviaBanner();
    });
  }

  const btnNuevo = $('#aparNuevoSlide');
  if (btnNuevo) btnNuevo.addEventListener('click', nuevo);

  const btnHero = $('#aparGuardarHero');
  if (btnHero) btnHero.addEventListener('click', () => guardarHero(btnHero));

  const btnOrden = $('#aparGuardarOrden');
  if (btnOrden) btnOrden.addEventListener('click', () => guardarOrden(btnOrden));

  const btnLimpiar = $('#aparLimpiarOrden');
  if (btnLimpiar) btnLimpiar.addEventListener('click', () => limpiarOrden(btnLimpiar));

  const selAcomodar = $('#aparAcomodar');
  if (selAcomodar) selAcomodar.addEventListener('change', () => acomodarPor(selAcomodar.value));

  const vista = $('.apar-vista');
  if (vista) {
    vista.addEventListener('click', (e) => {
      const b = e.target.closest('[data-vista]');
      if (!b) return;
      VISTA_ORDEN = b.dataset.vista;
      $$('.apar-vista-btn').forEach((x) => x.classList.toggle('activo', x === b));
      pintarOrdenAgentes();
    });
  }

  // Palomear a un agente para la portada
  const olPortada = $('#aparOrden');
  if (olPortada) {
    olPortada.addEventListener('change', (e) => {
      const chk = e.target.closest('[data-portada]');
      if (!chk) return;
      const a = ORDEN_EDIT.find((x) => String(x.id) === chk.dataset.portada);
      if (!a) return;
      if (chk.checked && ORDEN_EDIT.filter((x) => x.en_portada).length >= MAX_PORTADA) {
        chk.checked = false;
        showToast(`La portada admite ${MAX_PORTADA}. Quita a alguno primero.`, 'error');
        return;
      }
      a.en_portada = chk.checked;
      // Se actualiza en sitio en vez de repintar los 30: repintar mueve el
      // scroll y hace perder de vista la casilla que se acaba de tocar, que
      // con treinta agentes en el celular es exasperante.
      const fila = chk.closest('.apar-fila, .apar-ficha');
      if (fila) fila.classList.toggle('en-portada', chk.checked);
      refrescarTopePortada();
    });
  }

  // «Aleatorio cada hora»: marcarlo borra la selección; desmarcarlo no elige
  // por su cuenta, que sería decidir por el Director.
  const chkAleatorio = $('#aparAleatorio');
  if (chkAleatorio) {
    chkAleatorio.addEventListener('change', () => {
      if (chkAleatorio.checked) {
        const habia = ORDEN_EDIT.filter((a) => a.en_portada).length;
        ORDEN_EDIT.forEach((a) => { a.en_portada = false; });
        pintarOrdenAgentes();
        if (habia) showToast('Selección borrada. La portada rotará sola.');
      } else {
        // Sin nadie elegido no hay modo manual posible: se vuelve a marcar.
        pintarEstadoPortada();
        showToast('Palomea a los agentes que quieras fijar en la portada.');
      }
    });
  }
}

async function guardarHero(btn) {
  if (!window.sbClient) { showToast('En modo demo no se guarda.', 'error'); return; }
  const vacio = HERO_EDIT.find((s) => !s.titulo || !s.titulo.trim());
  if (vacio) { showToast('Hay un banner sin título.', 'error'); return; }
  const sinAgente = HERO_EDIT.find((s) => s.fondo === 'agente' && !s.agente_id);
  if (sinAgente) { showToast('Un banner con foto de agente no tiene agente elegido.', 'error'); return; }

  btn.disabled = true;
  const antes = btn.innerHTML;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…';
  try {
    // Se borra y se reinserta: mantener el diff de altas, bajas y cambios de
    // orden con upserts sale más frágil que rehacer una tabla de cinco filas.
    const { error: eDel } = await sbClient.from('hero_slides').delete()
      .not('id', 'is', null);
    if (eDel) throw eDel;

    if (HERO_EDIT.length) {
      const filas = HERO_EDIT.map((s, i) => ({
        orden: i, activo: !!s.activo, fondo: s.fondo || 'marca',
        etiqueta: s.etiqueta || null, titulo: s.titulo.trim(),
        titulo_acento: s.titulo_acento || null, texto: s.texto || null,
        cta_texto: s.cta_texto || null, cta_url: s.cta_url || null,
        agente_id: s.fondo === 'agente' ? s.agente_id : null,
        director_id: MI_USUARIO_ID,
      }));
      const { error } = await sbClient.from('hero_slides').insert(filas);
      if (error) throw error;
    }
    showToast('Portada actualizada. Recarga el sitio para verla.');
    await cargarApariencia();
    pintarSlidesHero();
  } catch (e) {
    showToast('No se pudo guardar: ' + e.message, 'error');
  } finally {
    btn.disabled = false; btn.innerHTML = antes;
  }
}

async function guardarOrden(btn) {
  if (!window.sbClient) { showToast('En modo demo no se guarda.', 'error'); return; }
  btn.disabled = true;
  const antes = btn.innerHTML;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…';
  try {
    // Primero se quita a TODOS de la portada y luego se marca a los elegidos.
    // Al revés, marcar al séptimo antes de haber liberado hueco choca con el
    // tope de la base, aunque el resultado final sí quepa.
    const { error: eLimpia } = await sbClient.from('agentes')
      .update({ en_portada: false }).eq('en_portada', true);
    if (eLimpia) throw eLimpia;

    // Uno por uno: `upsert` sobre la vista no vale y un update masivo pediría
    // una función en la base. Son 30 filas, se nota poco.
    for (let i = 0; i < ORDEN_EDIT.length; i++) {
      const { error } = await sbClient.from('agentes')
        .update({ orden_publico: i + 1, en_portada: !!ORDEN_EDIT[i].en_portada })
        .eq('id', ORDEN_EDIT[i].id);
      if (error) throw error;
    }
    const enPortada = ORDEN_EDIT.filter((a) => a.en_portada).length;
    showToast(enPortada
      ? `Guardado. En la portada saldrán los ${enPortada} que elegiste.`
      : 'Guardado. La portada seguirá rotando sola cada hora.');
  } catch (e) {
    showToast('No se pudo guardar el orden: ' + e.message, 'error');
  } finally {
    btn.disabled = false; btn.innerHTML = antes;
  }
}

async function limpiarOrden(btn) {
  if (!window.sbClient) { showToast('En modo demo no se guarda.', 'error'); return; }
  if (!confirm('¿Quitar el orden manual? Vuelven a ordenarse por destacado y calificación.')) return;
  btn.disabled = true;
  try {
    const { error } = await sbClient.from('agentes')
      .update({ orden_publico: null }).not('id', 'is', null);
    if (error) throw error;
    showToast('Listo, vuelven al orden automático.');
  } catch (e) {
    showToast('No se pudo limpiar: ' + e.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

/* ===========================================================================
   32. «Más» — el resto de secciones del panel en móvil

   Los dos paneles tienen 10-11 secciones en la barra lateral, pero esa barra
   se oculta por debajo de 900px y el menú inferior solo lleva cuatro. Las
   demás quedaban inalcanzables desde el celular: en el panel del Director,
   siete; en el del Agente, seis — y el agente trabaja desde el teléfono todo
   el día.

   La hoja se construye LEYENDO la barra lateral, que sigue en el DOM aunque
   el CSS la oculte. Así no hay una segunda lista que mantener: al añadir una
   sección al menú lateral aparece sola aquí.
   =========================================================================== */
function initMasSecciones(ir) {
  const btn = $('[data-mas]');
  if (!btn) return;

  const cerrar = () => {
    const h = $('#panelMas');
    if (h) h.remove();
    btn.classList.remove('activo');
  };

  btn.addEventListener('click', () => {
    if ($('#panelMas')) { cerrar(); return; }

    const items = $$('.admin-nav-item[data-sec], .agente-nav-item[data-sec]');
    const enElMenuInferior = new Set(
      $$('.panel-bottom-nav-item[data-sec]').map((b) => b.dataset.sec));

    const hoja = document.createElement('div');
    hoja.id = 'panelMas';
    hoja.className = 'panel-mas';
    hoja.innerHTML = `
      <div class="panel-mas-fondo"></div>
      <div class="panel-mas-hoja" role="dialog" aria-label="Más secciones">
        <div class="panel-mas-asa"></div>
        <div class="panel-mas-lista">
          ${items.map((b) => {
            const icono = b.querySelector('i');
            // El texto del botón sin el número del distintivo pendiente.
            const txt = [...b.childNodes]
              .filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
            const badge = b.querySelector('.badge');
            const pend = badge && badge.textContent.trim();
            return `<button data-ir="${esc(b.dataset.sec)}"
                       class="panel-mas-item${b.classList.contains('activo') ? ' activo' : ''}
                              ${enElMenuInferior.has(b.dataset.sec) ? ' ya-abajo' : ''}">
                      <i class="${icono ? icono.className : 'fas fa-circle'}"></i>
                      <span>${esc(txt)}</span>
                      ${pend ? `<span class="badge">${esc(pend)}</span>` : ''}
                    </button>`;
          }).join('')}
        </div>
      </div>`;
    document.body.appendChild(hoja);
    btn.classList.add('activo');

    hoja.addEventListener('click', (e) => {
      if (e.target.closest('.panel-mas-fondo')) { cerrar(); return; }
      const b = e.target.closest('[data-ir]');
      if (!b) return;
      cerrar();
      ir(b.dataset.ir);
    });
  });

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrar(); });
}

/* Sube la imagen de fondo de un banner a Supabase Storage (bucket `hero`).

   El nombre lleva marca de tiempo y un tramo aleatorio: si se subiera siempre
   con el mismo nombre, la CDN seguiría sirviendo la anterior durante horas y
   parecería que el cambio no se guardó. */
async function subirImagenBanner(archivo, i, input) {
  if (!archivo) return;
  if (!window.sbClient) {
    showToast('En modo demo no se pueden subir imágenes.', 'error');
    input.value = ''; return;
  }
  // Se comprueba antes de subir para no esperar a que viaje el archivo entero.
  // El límite de verdad lo impone el bucket, que no se puede saltar desde aquí.
  if (!IMG_TIPOS.includes(archivo.type)) {
    showToast('Tiene que ser JPG, PNG o WEBP.', 'error');
    input.value = ''; return;
  }
  if (archivo.size > IMG_MAX_BYTES) {
    showToast(`La imagen pesa ${(archivo.size / 1048576).toFixed(1)} MB y el máximo son 3.`, 'error');
    input.value = ''; return;
  }

  const etiqueta = input.closest('.apar-subir-btn');
  const textoPrevio = etiqueta ? etiqueta.innerHTML : '';
  if (etiqueta) etiqueta.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Subiendo…';

  try {
    const ext = (archivo.name.split('.').pop() || 'jpg').toLowerCase().slice(0, 4);
    const nombre = `banner-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await sbClient.storage.from('hero')
      .upload(nombre, archivo, { cacheControl: '31536000', upsert: false });
    if (error) throw error;

    const { data } = sbClient.storage.from('hero').getPublicUrl(nombre);
    HERO_EDIT[i].imagen_url = data.publicUrl;
    HERO_EDIT[i].fondo = 'imagen';
    BANNER_ACTIVO = i;
    pintarSlidesHero();
    showToast('Imagen lista. Recuerda guardar.');
  } catch (e) {
    // El mensaje de Supabase dice el motivo real (tamaño, tipo, permisos);
    // un «no se pudo» a secas dejaría al Director sin saber qué corregir.
    showToast('No se pudo subir: ' + e.message, 'error');
    if (etiqueta) etiqueta.innerHTML = textoPrevio;
    input.value = '';
  }
}

/* ===========================================================================
   33. Recuperación de contraseña

   Dos caminos, y hacen falta los dos porque cada uno tapa el hueco del otro:

     · «Olvidé mi contraseña» (aquí) — sirve justo cuando ya NO puedes entrar,
       que es el caso que importa. Va por correo, así que depende de que el
       correo de acceso sea una bandeja real.
     · Cambiarla desde el panel (`abrirCambioPassword()`, sección 23) — no
       depende del correo, pero exige poder entrar.

   Decisión del 1-sep-2026: el agente cambia la suya. Eso corrige la §11 de
   CLAUDE.md, heredada del proyecto de referencia, que decía que las
   credenciales las administra el Director. El correo de acceso SÍ lo sigue
   administrando él; la contraseña no tiene por qué conocerla nadie más.

   Lo que hace falta del lado de Supabase, y sin esto el enlace no llega:
     1. Authentication → URL Configuration → Redirect URLs: dar de alta
        `https://pakogq.github.io/asegura-demo/recuperar.html` y
        `http://localhost:8080/recuperar.html`. Una URL fuera de la lista se
        ignora y el correo manda al Site URL, donde no hay nada que la atienda.
     2. SMTP propio. El remitente de fábrica solo escribe a miembros del
        proyecto y va limitado a unos pocos correos por hora: sirve para probar
        con la cuenta de Paco y para nada más.
   =========================================================================== */

/* La página vive junto a las demás, y el sitio NO está en la raíz del dominio
   (§PWA): se resuelve contra la URL actual en vez de escribir una absoluta. */
function urlRecuperar() {
  return new URL('recuperar.html', location.href).href;
}

/* El enlace se INYECTA en el modal de acceso en vez de escribirlo en los
   nueve HTML que lo repiten. Nueve copias del mismo markup es exactamente
   donde una se queda atrás. */
function initEnlaceOlvide() {
  const modal = $('#loginModal');
  if (!modal || modal.querySelector('.login-olvide')) return;
  const btn = modal.querySelector('[onclick*="doLogin"]');
  if (!btn) return;
  btn.insertAdjacentHTML('afterend', `
    <button type="button" class="login-olvide" onclick="abrirOlvide()">
      ¿Olvidaste tu contraseña?
    </button>`);
}

function abrirOlvide() {
  closeModal('loginModal');   // dos overlays encimados se ven como un error
  const previo = ($('#loginEmail') || {}).value || '';
  modalCuenta('modalOlvide', 'Recuperar contraseña', `
    <p class="modal-texto">Escribe el correo con el que entras. Te llega un
      enlace para poner una contraseña nueva.</p>
    <div class="form-group">
      <label class="form-label" for="olvideMail">Correo de acceso</label>
      <input class="form-input" id="olvideMail" type="email" autocomplete="username"
             value="${esc(previo.trim())}" />
    </div>
    <p class="modal-texto imp-nota">
      El enlace vale una hora y sirve una sola vez. Si no llega, revisa la
      carpeta de correo no deseado.
    </p>`, 'Enviar enlace');

  $('#modalOlvideOk').addEventListener('click', async () => {
    const aviso = $('#modalOlvideAviso');
    const mail  = $('#olvideMail').value.trim();
    const fallar = (m) => { aviso.innerHTML = `<p class="imp-error">${esc(m)}</p>`; };

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return fallar('Ese correo no tiene forma válida.');
    if (!window.sbClient) return fallar('El sistema todavía no está conectado a su base de datos.');

    const btn = $('#modalOlvideOk');
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Enviando…';
    aviso.innerHTML = '';

    const { error } = await sbClient.auth.resetPasswordForEmail(mail, {
      redirectTo: urlRecuperar(),
    });

    /* Un «ese correo no existe» le diría a cualquiera qué cuentas hay dadas de
       alta. El mensaje es el mismo exista o no, que es además lo que responde
       Supabase. Solo se distinguen los fallos que el usuario puede resolver:
       sin internet, o demasiados intentos seguidos. */
    if (error && /rate limit|over_email_send|too many/i.test(error.message || '')) {
      btn.disabled = false;
      btn.innerHTML = 'Enviar enlace';
      return fallar('Se pidieron demasiados enlaces seguidos. Espera unos minutos.');
    }
    if (error && /failed to fetch|network/i.test(error.message || '')) {
      btn.disabled = false;
      btn.innerHTML = 'Enviar enlace';
      return fallar('No hay conexión con el servidor. Revisa tu internet.');
    }
    if (error) console.warn('resetPasswordForEmail:', error.message);

    aviso.innerHTML = `<p class="imp-ok"><i class="fas fa-circle-check"></i>
      Si <b>${esc(mail)}</b> es una cuenta del equipo, ya va en camino el enlace.
      Ábrelo desde este mismo teléfono o computadora.</p>`;
    btn.remove();
  });
}

/* ---------------------------------------------------------------------------
   La página recuperar.html

   El enlace de Supabase pasa por su /auth/v1/verify y aterriza aquí con los
   tokens en el HASH. supabase-js los lee y LIMPIA la barra de direcciones en
   cuanto arranca, así que para cuando corre este código el hash ya no está:
   recuperar.html lo guarda en `window.__RECU_HASH` con un <script> puesto
   ANTES del CDN. Sin eso no hay forma de distinguir «vengo de un enlace» de
   «entré a la página a mano».
   --------------------------------------------------------------------------- */

function pintarRecuperar(html) {
  const caja = $('#recCaja');
  if (caja) caja.innerHTML = html;
}

function recAvisoLink(titulo, texto) {
  return `
    <h1>${esc(titulo)}</h1>
    <p>${texto}</p>
    <a class="btn btn-acento btn-lg" href="index.html#acceso">
      <i class="fas fa-right-to-bracket"></i> Ir al acceso
    </a>`;
}

/* supabase-js procesa el hash de forma asíncrona al crearse el cliente: no hay
   evento que esperar sin condiciones, así que se sondea un rato corto. Devuelve
   null si el enlace ya se usó o caducó — Supabase no da sesión y punto. */
async function esperarSesionRecuperacion(msMax = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < msMax) {
    const { data } = await sbClient.auth.getSession();
    if (data && data.session) return data.session;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

async function initRecuperar() {
  if (!$('#recCaja')) return;   // solo en recuperar.html

  const hash   = String(window.__RECU_HASH || '').replace(/^#/, '');
  const params = new URLSearchParams(hash);
  const query  = new URLSearchParams(location.search);

  if (!window.sbClient) {
    pintarRecuperar(recAvisoLink('No hay conexión con la base',
      'El sitio no está conectado a su base de datos, así que no se puede cambiar nada. Avisa a quien lo administra.'));
    return;
  }

  /* Supabase manda el motivo en el propio hash cuando el enlace ya no sirve.
     Decirlo es la diferencia entre pedir otro y probar el mismo diez veces. */
  if (params.get('error') || params.get('error_code')) {
    const codigo = params.get('error_code') || '';
    const vencido = /expired|otp_expired/i.test(codigo + ' ' + (params.get('error_description') || ''));
    pintarRecuperar(recAvisoLink(
      vencido ? 'El enlace ya venció' : 'Ese enlace no sirve',
      vencido
        ? 'Los enlaces valen una hora y se usan una sola vez. Pide otro desde «¿Olvidaste tu contraseña?».'
        : 'Puede que se haya usado ya, o que se haya cortado al copiarlo. Pide uno nuevo desde «¿Olvidaste tu contraseña?».'));
    return;
  }

  const vieneDeEnlace = params.has('access_token') || params.get('type') === 'recovery' || query.has('code');
  if (!vieneDeEnlace) {
    pintarRecuperar(recAvisoLink('Aquí no hay nada que hacer todavía',
      'Esta página solo funciona abriendo el enlace que te llega por correo. Pídelo desde «¿Olvidaste tu contraseña?» en la pantalla de acceso.'));
    return;
  }

  /* Rama PKCE: hoy el proyecto usa el flujo implícito (tokens en el hash), pero
     si algún día se activa PKCE el enlace llega con ?code= y sin hash. */
  if (query.has('code') && sbClient.auth.exchangeCodeForSession) {
    try { await sbClient.auth.exchangeCodeForSession(query.get('code')); }
    catch (e) { console.warn('exchangeCodeForSession:', e.message); }
  }

  const sesion = await esperarSesionRecuperacion();
  if (!sesion) {
    pintarRecuperar(recAvisoLink('El enlace ya no es válido',
      'Vale una hora y sirve una sola vez. Pide otro desde «¿Olvidaste tu contraseña?» en la pantalla de acceso.'));
    return;
  }

  const correo = (sesion.user && sesion.user.email) || '';
  pintarRecuperar(`
    <h1>Pon tu contraseña nueva</h1>
    <p>Vas a cambiar la de <b>${esc(correo || 'tu cuenta')}</b>.</p>
    <div class="rec-form">
      ${campoPassword('recNueva', 'Contraseña nueva', 'new-password',
        'Mínimo 8 caracteres. Guárdala en tu gestor de contraseñas.')}
      ${campoPassword('recRepite', 'Repite la nueva', 'new-password')}
      <button class="btn btn-acento btn-lg w-full" id="recOk">
        <i class="fas fa-key"></i> Guardar contraseña
      </button>
      <div id="recAviso"></div>
    </div>`);

  $('#recOk').addEventListener('click', async () => {
    const aviso  = $('#recAviso');
    const nueva  = $('#recNueva').value;
    const repite = $('#recRepite').value;
    const fallar = (m) => { aviso.innerHTML = `<p class="imp-error">${esc(m)}</p>`; };

    if (nueva.length < 8) return fallar('Tiene que tener al menos 8 caracteres.');
    if (nueva !== repite) return fallar('Las dos no coinciden.');

    const btn = $('#recOk');
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…';
    aviso.innerHTML = '';
    try {
      const { error } = await sbClient.auth.updateUser({ password: nueva });
      if (error) throw error;

      /* Se cierra la sesión que abrió el enlace y se le pide entrar. Así la
         contraseña nueva queda probada de verdad, y un enlace reenviado a
         quien no debe no deja una sesión viva rondando. `signOut()` es una
         promesa: se espera antes de pintar nada (§20). */
      try { await sbClient.auth.signOut(); } catch (e) { /* la sesión local ya no importa */ }

      pintarRecuperar(`
        <h1>Listo</h1>
        <p>Tu contraseña quedó cambiada. Entra con la nueva.</p>
        <a class="btn btn-acento btn-lg" href="index.html#acceso">
          <i class="fas fa-right-to-bracket"></i> Iniciar sesión
        </a>`);
    } catch (e) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-key"></i> Guardar contraseña';
      // Supabase rechaza por su cuenta las contraseñas cortas o repetidas;
      // su mensaje dice cuál de las dos, y eso es más útil que un genérico.
      fallar(/same.*password/i.test(e.message || '')
        ? 'Esa es la contraseña que ya tenías. Escribe una distinta.'
        : (e.message || 'No se pudo cambiar.'));
    }
  });
}

/* Al volver del correo se aterriza en la portada, y pedirle al usuario que
   además busque el botón de acceso sobra. `#acceso` abre el modal solo. */
function initAbrirAccesoPorHash() {
  if (location.hash === '#acceso' && $('#loginModal')) openModal('loginModal');
}

/* ===========================================================================
   34. «Asígnenme un agente»

   La landing del externo (§18 de CLAUDE.md) hace una cosa mejor que nuestro
   directorio: al cliente que no quiere comparar treinta perfiles le resuelve
   la elección. Pide tres datos y asigna. Nuestro directorio, en cambio, le
   pone treinta tarjetas delante y le dice «tú verás».

   Se copia la idea, no el método, porque el método tiene dos defectos:

     · Pide nombre y WhatsApp ANTES de enseñar nada. Aquí no hace falta: el
       visitante ve a quién le tocó sin dejar un solo dato, y decide después.
       Sus datos son suyos hasta que agenda.
     · No dice a quién le asignó ni por qué. Aquí se enseña el agente completo
       —foto, cédula, zona, calificación— y los MOTIVOS de la elección. Un
       cliente que entiende por qué le tocó ese agente llega distinto a la cita.

   Y una tercera cosa, que es del Director más que del cliente: entre agentes
   parejos se reparte al azar. Si el criterio fuera determinista, el mejor
   colocado se llevaría todas las asignaciones y el resto del equipo no vería
   una sola cita del directorio.
   =========================================================================== */

/* Puntuación explicable: cada sumando tiene su motivo en palabras, y son los
   mismos que se le enseñan al visitante. Si algún día hay que defender por qué
   le tocó Ana y no Luis, la respuesta está aquí y no en una caja negra. */
function puntuarAgente(a, opciones) {
  const { ramo, ubicacion } = opciones;
  let puntos = 0;
  const motivos = [];

  if (ramo && (a.especialidades || []).includes(ramo)) {
    puntos += 40;
    motivos.push(`Es su especialidad: ${(RAMOS[ramo] || {}).label || ramo}`);
  } else if (ramo && (a.ramos || []).includes(ramo)) {
    puntos += 25;
    motivos.push(`Maneja ${(RAMOS[ramo] || {}).label || ramo}`);
  }

  if (a.disponible) {
    puntos += 20;
    motivos.push('Tiene la agenda abierta hoy');
  }

  if (ubicacion && a.lat != null && a.lng != null) {
    const km = distanciaKm(ubicacion.lat, ubicacion.lng, a.lat, a.lng);
    // Cerca suma mucho; lejos no resta, porque en media Jalisco no hay nadie y
    // penalizar la distancia dejaría a esos visitantes sin nadie «bueno».
    puntos += Math.max(0, 25 - km);
    motivos.push(km < 1 ? 'A menos de un kilómetro de ti'
                        : `A ${km.toFixed(1)} km de donde estás`);
  }

  if (a.calificacion) {
    puntos += Number(a.calificacion) * 3;
    if (Number(a.calificacion) >= 4.5) {
      motivos.push(`${Number(a.calificacion).toFixed(1)}★ de ${a.num_resenas || 0} clientes`);
    }
  }

  if (a.verificado) {
    puntos += 5;
    motivos.push('Cédula verificada por el Director');
  }

  return { puntos, motivos };
}

function elegirAgente(opciones) {
  const candidatos = AGENTES
    .filter((a) => !opciones.ramo || (a.ramos || []).includes(opciones.ramo))
    /* Si el visitante está fuera de la zona metropolitana, la única forma real
       de atenderlo es en línea. Asignarle a alguien que solo recibe en oficina
       y decirle «te atiende en línea» sería mentirle a 190 km de distancia. */
    .filter((a) => !opciones.soloVideo || (a.modalidades || []).includes('videollamada'))
    .map((a) => ({ agente: a, ...puntuarAgente(a, opciones) }))
    .sort((x, y) => y.puntos - x.puntos);

  if (!candidatos.length) return null;

  /* Empatar por los pelos no debería decidir quién come. Se toma a los que
     están dentro de un margen del mejor y se sortea entre ellos: el visitante
     recibe a alguien igual de bueno, y el equipo se reparte las citas. */
  const techo = candidatos[0].puntos;
  const parejos = candidatos.filter((c) => c.puntos >= techo - 8);
  return parejos[Math.floor(Math.random() * parejos.length)];
}

/* Hasta dónde se considera «cerca». La zona metropolitana mide unos 30 km de
   punta a punta —de Tlajomulco a Zapopan hay 28—, así que a más de 40 el
   visitante ya no tiene a nadie al lado, venga de donde venga el dato. */
const KM_COBERTURA_CERCANA = 40;

/* Dónde está el visitante y si eso cae en zona atendida. Unifica los dos
   orígenes posibles, que es justo lo que faltaba:

     · Escribió su CP  → se sabe el nombre del sitio y si es zona nuestra.
     · Dio ubicación   → no hay nombre, así que se DEDUCE midiendo al agente
                         más cercano. Sin esto, quien daba GPS desde Vallarta
                         se saltaba el filtro de videollamada.

   Se detectó en producción: bastaba escribir el CP en el buscador y pulsar
   «Asígnenme uno» para que la comprobación no se hiciera. La promesa del texto
   y el filtro tienen que salir del mismo sitio o se separan. */
function lugarActual() {
  if (CP_BUSCADO) return ubicarPorCP(CP_BUSCADO);
  if (!UBICACION_CLIENTE) return null;
  const conCoords = AGENTES.filter((a) => a.lat != null && a.lng != null);
  if (!conCoords.length) return null;
  const cercano = Math.min(...conCoords.map((a) =>
    distanciaKm(UBICACION_CLIENTE.lat, UBICACION_CLIENTE.lng, a.lat, a.lng)));
  return {
    nombre: 'tu zona',
    centro: UBICACION_CLIENTE,
    propia: cercano <= KM_COBERTURA_CERCANA,
  };
}

/* Punto de entrada desde los botones. Si ya se sabe dónde está el visitante
   —porque escribió su CP o dio ubicación— se asigna directo; si no, se le
   pregunta lo mínimo. */
function asignarAgente(ramoPreferido) {
  const ramo = ramoPreferido
    || ($('#searchRamo') && $('#searchRamo').value)
    || FILTROS.ramo || '';

  if (UBICACION_CLIENTE) { pintarAsignado(ramo, UBICACION_CLIENTE, lugarActual()); return; }
  pedirCPParaAsignar(ramo);
}

function pedirCPParaAsignar(ramo) {
  const viejo = $('#modalAsignar');
  if (viejo) viejo.remove();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modalAsignar">
      <div class="modal" id="modalAsignarCaja">
        <div class="modal-header">
          <h3 class="modal-title">Te buscamos agente</h3>
          <button class="modal-close" onclick="closeModal('modalAsignar')"><i class="fas fa-times"></i></button>
        </div>
        <!-- Dos caminos, y el orden importa: primero el que entiende el caso,
             después el atajo. Quien ya sabe lo que quiere baja tres centímetros
             y escribe su CP; quien no lo sabe encuentra la puerta arriba. -->
        <button type="button" class="ia-invita" onclick="closeModal('modalAsignar');abrirAsistente()">
          <span class="ia-invita-icono"><i class="fas fa-comments"></i></span>
          <span>
            <b>Cuéntanos tu caso</b>
            <small>«Tengo un Sentra 2022 sin seguro y quiero gastos médicos».
                   Te hacemos un par de preguntas y te pasamos con quien sabe.</small>
          </span>
          <i class="fas fa-chevron-right ia-invita-flecha"></i>
        </button>

        <div class="ia-o"><span>o si prefieres ir directo</span></div>

        <p class="modal-sub">Dos datos y listo. No pedimos tu nombre ni tu
          teléfono: eso lo decides tú si agendas.</p>
        <div class="form-group">
          <label class="form-label" for="asigRamo">¿Qué seguro o inversión buscas?</label>
          <select class="form-input" id="asigRamo"></select>
        </div>
        <div class="form-group">
          <label class="form-label" for="asigCP">Tu código postal</label>
          <input class="form-input" id="asigCP" type="text" inputmode="numeric"
                 maxlength="5" placeholder="44630" autocomplete="postal-code" />
        </div>
        <div id="asigAviso"></div>
        <button class="btn btn-acento w-full" id="asigOk">
          <i class="fas fa-wand-magic-sparkles"></i> Buscar mi agente
        </button>
        <button type="button" class="login-olvide" onclick="closeModal('modalAsignar');location.href='agentes.html'">
          Prefiero verlos todos
        </button>
      </div>
    </div>`);
  openModal('modalAsignar');

  /* Las opciones se generan desde `RAMOS`, nunca escritas a mano: así el día
     que entre un ramo nuevo aparece aquí solo, como ya pasa en el buscador,
     el directorio y la postulación. «Todavía no lo sé» va primero y es el
     valor por defecto — quien abre esta ventana muchas veces es justamente
     quien no lo sabe, y obligarle a elegir sería devolverle el problema. */
  $('#asigRamo').innerHTML =
    '<option value="">Todavía no lo sé</option>' +
    Object.entries(RAMOS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
  // Si venía con un ramo elegido en el buscador o en el directorio, se respeta.
  if (ramo) $('#asigRamo').value = ramo;

  const lanzar = () => {
    // Manda lo que haya elegido AQUÍ: si cambió de idea en esta ventana, esa
    // es la respuesta más reciente y la que vale.
    const elegido = $('#asigRamo').value || ramo;
    const cp = $('#asigCP').value.trim();
    const aviso = $('#asigAviso');
    if (!esCP(cp)) {
      aviso.innerHTML = '<p class="imp-error">Son cinco dígitos, como 44630.</p>';
      return;
    }
    const u = ubicarPorCP(cp);
    if (!u || !u.centro) {
      aviso.innerHTML = '<p class="imp-error">Ese código postal no es de Jalisco. Si estás fuera, escríbenos por WhatsApp.</p>';
      return;
    }
    CP_BUSCADO = cp;
    UBICACION_CLIENTE = u.centro;
    pintarAsignado(elegido, u.centro, u);
  };
  $('#asigOk').addEventListener('click', lanzar);
  $('#asigCP').addEventListener('keydown', (e) => { if (e.key === 'Enter') lanzar(); });
  // El foco va al código postal y no al desplegable: el ramo ya trae un valor
  // válido por defecto y el CP es el único campo que hay que escribir.
  $('#asigCP').focus();
}

function pintarAsignado(ramo, ubicacion, lugar) {
  const fuera = Boolean(lugar && !lugar.propia);
  const elegido = elegirAgente({ ramo, ubicacion, soloVideo: fuera });
  const caja = $('#modalAsignarCaja');

  if (!elegido) {
    // Se dice cuál de las dos condiciones falló: sin eso, el visitante no sabe
    // si quitar el producto o si es que está demasiado lejos.
    const html = fuera
      ? `<p class="imp-error">Nadie del equipo atiende ese producto por
         videollamada todavía. Escríbenos por WhatsApp y lo resolvemos.</p>`
      : `<p class="imp-error">No encontramos a nadie con ese perfil. Prueba sin
         filtro de producto.</p>`;
    if (caja) $('#asigAviso').innerHTML = html;
    else showToast('No encontramos a nadie con ese perfil.', 'error');
    return;
  }

  const a = elegido.agente;
  const cuerpo = `
    <div class="modal-header">
      <h3 class="modal-title">Tu agente</h3>
      <button class="modal-close" onclick="closeModal('modalAsignar')"><i class="fas fa-times"></i></button>
    </div>
    ${fuera ? `<p class="modal-sub">${lugar.nombre === 'tu zona'
         ? 'No tenemos agente cerca de ti'
         : `Todavía no hay agente en ${esc(lugar.nombre)}`},
       así que te asignamos al que mejor te puede atender en línea.</p>` : ''}
    <div class="asig-agente">
      <img src="${esc(a.foto)}" alt="${esc(a.nombre)}" />
      <div>
        <h4>${esc(a.nombre)} ${a.verificado ? '<i class="fas fa-circle-check ver-badge"></i>' : ''}</h4>
        <p class="asig-titulo">${esc(a.titulo || '')}</p>
        <p class="asig-meta"><i class="fas fa-location-dot"></i> ${esc(a.zona || '')}
           · Cédula ${esc(a.cedula || '—')}</p>
      </div>
    </div>
    <ul class="asig-motivos">
      ${elegido.motivos.map((m) => `<li><i class="fas fa-check"></i> ${esc(m)}</li>`).join('')}
    </ul>
    <a class="btn btn-acento w-full" href="perfil.html?a=${esc(a.slug)}">
      <i class="fas fa-calendar-check"></i> Ver su perfil y agendar
    </a>
    <button type="button" class="login-olvide" id="asigOtro">Enséñame otro</button>`;

  if (caja) {
    caja.innerHTML = cuerpo;
  } else {
    document.body.insertAdjacentHTML('beforeend',
      `<div class="modal-overlay" id="modalAsignar"><div class="modal" id="modalAsignarCaja">${cuerpo}</div></div>`);
    openModal('modalAsignar');
  }
  // «Enséñame otro» vuelve a sortear: como los parejos se eligen al azar,
  // insistir da otro nombre en vez de repetir el mismo eternamente.
  const otro = $('#asigOtro');
  if (otro) otro.addEventListener('click', () => pintarAsignado(ramo, ubicacion, lugar));
}

/* ===========================================================================
   35. El asistente

   Qué resuelve: el visitante que no sabe lo que necesita. El directorio le
   pide que elija ramo y zona; el buscador, que sepa un nombre. Alguien que
   solo puede decir «tengo un Sentra 2022 sin seguro y quiero gastos médicos»
   no encaja en ninguna de las dos puertas. El asistente traduce eso.

   DÓNDE ESTÁ LA INTELIGENCIA: en `supabase/functions/asistente`, no aquí. La
   API key de Anthropic daría acceso de pago a la cuenta del Director y en el
   navegador sería pública. Este archivo solo conversa con esa función.

   LÍMITE CNSF (CLAUDE.md §15): el asistente NO asesora ni cotiza —eso exige
   cédula A1/A2—. Entiende el caso, pregunta lo justo y prepara la cita. La
   frontera está en el prompt del servidor Y escrita en esta pantalla, porque
   el visitante tiene derecho a saber con qué está hablando.

   PRIVACIDAD: la conversación vive en memoria y se pierde al cerrar. Lo único
   que se guarda es el RESUMEN, y solo si el visitante agenda: viaja con la
   cita, para el agente que él eligió. Ver `db/13_asistente_ia.sql`.
   =========================================================================== */

const IA = {
  mensajes: [],      // [{role, content}] — lo que va y viene con el servidor
  resumen: null,     // lo que devolvió `preparar_resumen`
  turnos: 0,
  ocupado: false,
  // ¿El servidor real llegó a contestar alguna vez en esta sesión? Es lo que
  // distingue «no está desplegado» de «se cayó a mitad de la conversación».
  huboServidor: false,
};

function urlAsistente() {
  if (!window.CONFIG || !CONFIG.SUPABASE_URL) return null;
  return `${CONFIG.SUPABASE_URL.replace(/\/$/, '')}/functions/v1/asistente`;
}

/* Arranque limpio: sin esto, el segundo visitante de la misma pestaña heredaba
   la conversación del primero. */
function reiniciarIA() {
  IA.mensajes = []; IA.resumen = null; IA.turnos = 0; IA.ocupado = false;
  IA.huboServidor = false;
}

function abrirAsistente() {
  reiniciarIA();
  const viejo = $('#modalIA');
  if (viejo) viejo.remove();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modalIA">
      <div class="modal modal-ia">
        <div class="modal-header">
          <h3 class="modal-title">Cuéntanos tu caso</h3>
          <button class="modal-close" onclick="closeModal('modalIA')"><i class="fas fa-times"></i></button>
        </div>

        <div class="ia-hilo" id="iaHilo">
          <div class="ia-msg ia-bot">
            <p>Hola. Dime qué necesitas con tus palabras —lo que tienes, lo que
               te preocupa— y te consigo al asesor indicado.</p>
            <p class="ia-ejemplo">Por ejemplo: «tengo un Nissan Sentra 2022 sin
               seguro y quiero gastos médicos para mi familia».</p>
          </div>
        </div>

        <form class="ia-entrada" id="iaForm" autocomplete="off">
          <input class="form-input" id="iaTexto" type="text"
                 placeholder="Escribe tu caso…" maxlength="600" />
          <button class="btn btn-acento" id="iaEnviar" type="submit" aria-label="Enviar">
            <i class="fas fa-paper-plane"></i>
          </button>
        </form>

        <p class="ia-legal">
          <i class="fas fa-circle-info"></i>
          Esto es orientación, no asesoría: no damos precios ni recomendamos
          productos. Eso lo hace un asesor con cédula vigente, que es a quien te
          vamos a pasar. No escribas datos de tarjetas ni contraseñas.
          <!-- El enlace va aquí y no solo en el pie: este es el sitio donde la
               gente cuenta cosas de su salud y su dinero, y es donde tiene
               sentido poder comprobar qué se hace con ellas. -->
          <a href="privacidad.html" target="_blank" rel="noopener">Cómo tratamos
          lo que escribes</a>.
        </p>
      </div>
    </div>`);
  openModal('modalIA');

  $('#iaForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#iaTexto').value.trim();
    if (v) enviarAlAsistente(v);
  });
  setTimeout(() => { const c = $('#iaTexto'); if (c) c.focus(); }, 120);
}

function pintarMensajeIA(quien, texto) {
  const hilo = $('#iaHilo');
  if (!hilo) return;
  hilo.insertAdjacentHTML('beforeend', `
    <div class="ia-msg ia-${quien}">${
      // El texto del asistente se escapa igual que el del visitante: viene de
      // un modelo que a su vez leyó texto del visitante, así que no es HTML de
      // confianza. Solo se respetan los saltos de línea.
      esc(texto).replace(/\n+/g, '</p><p>').replace(/^/, '<p>') + '</p>'
    }</div>`);
  hilo.scrollTop = hilo.scrollHeight;
}

function pensandoIA(si) {
  const hilo = $('#iaHilo');
  const previo = $('#iaPensando');
  if (previo) previo.remove();
  if (!si || !hilo) return;
  hilo.insertAdjacentHTML('beforeend',
    `<div class="ia-msg ia-bot ia-pensando" id="iaPensando">
       <span></span><span></span><span></span>
     </div>`);
  hilo.scrollTop = hilo.scrollHeight;
}

async function enviarAlAsistente(texto) {
  if (IA.ocupado) return;
  const url = urlAsistente();

  IA.ocupado = true;
  IA.turnos += 1;
  $('#iaTexto').value = '';
  $('#iaTexto').disabled = true;
  $('#iaEnviar').disabled = true;
  pintarMensajeIA('yo', texto);
  IA.mensajes.push({ role: 'user', content: texto });
  pensandoIA(true);

  try {
    let data;

    if (IA_DEMO || !url) {
      /* Ya se sabe que no hay servidor: se responde con el guion. La espera
         corta no es decorativa —sin ella el guion contesta antes de que el
         visitante termine de leer su propio mensaje, y se nota falso—. */
      IA_DEMO = true;
      marcarAsistenteDemo();
      await new Promise((r) => setTimeout(r, 700));
      data = respuestaDemoIA(IA.mensajes);
    } else {
      const r = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // La anon key es pública por diseño; la Edge Function la pide igual
          // que el resto de la API de Supabase.
          apikey: CONFIG.SUPABASE_ANON_KEY,
          Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({ mensajes: IA.mensajes }),
      });
      data = await r.json().catch(() => ({}));
      if (r.ok) IA.huboServidor = true;

      /* 404 = la función no está desplegada. 503 = está, pero sin API key.
         Las dos significan «todavía no lo han encendido», y ahí el guion es
         mejor que un error. Cualquier otro fallo —429, 500, red— es un
         problema temporal del asistente REAL y se dice, no se tapa con
         respuestas de mentira que el visitante creería ciertas. */
      if (r.status === 404 || r.status === 503) {
        IA_DEMO = true;
        marcarAsistenteDemo();
        data = respuestaDemoIA(IA.mensajes);
      } else if (!r.ok) {
        pensandoIA(false);
        falloIA(data.error || 'No pudimos con eso.');
        return;
      }
    }

    pensandoIA(false);

    if (data.texto) {
      pintarMensajeIA('bot', data.texto);
      IA.mensajes.push({ role: 'assistant', content: data.texto });
    }

    if (data.resumen) {
      IA.resumen = data.resumen;
      cerrarConResumen();
      return;
    }

    $('#iaTexto').disabled = false;
    $('#iaEnviar').disabled = false;
    $('#iaTexto').focus();
  } catch (e) {
    /* Aquí cae también la función NO DESPLEGADA, y no por el 404: Supabase
       responde 404 al preflight OPTIONS sin `access-control-allow-methods`,
       así que el navegador bloquea el POST antes de que nadie pueda leer ese
       404. Comprobado con curl el 2-sep-2026. Por eso la rama de arriba no
       basta y hay que decidirlo también desde aquí.

       Si el servidor nunca contestó en esta sesión, se asume que todavía no
       está encendido y entra el guion —con su franja, que lo dice—. Si ya
       había contestado antes, esto es una caída de verdad y se avisa: taparla
       con respuestas de mentira sería lo peor de los dos mundos. */
    if (!IA.huboServidor) {
      IA_DEMO = true;
      marcarAsistenteDemo();
      pensandoIA(false);
      const data = respuestaDemoIA(IA.mensajes);
      if (data.texto) {
        pintarMensajeIA('bot', data.texto);
        IA.mensajes.push({ role: 'assistant', content: data.texto });
      }
      if (data.resumen) { IA.resumen = data.resumen; cerrarConResumen(); return; }
      $('#iaTexto').disabled = false;
      $('#iaEnviar').disabled = false;
      $('#iaTexto').focus();
      return;
    }
    console.error('asistente:', e);
    pensandoIA(false);
    falloIA('Se cortó la conexión. Puedes elegir agente tú mismo.');
  } finally {
    IA.ocupado = false;
  }
}

/* Cuando el asistente falla, el visitante NO se queda encerrado: se le ofrece
   la puerta de siempre. Una función nueva que rompe el camino que ya existía
   es peor que no tener la función. */
function falloIA(msg) {
  const hilo = $('#iaHilo');
  if (!hilo) return;
  pensandoIA(false);
  hilo.insertAdjacentHTML('beforeend', `
    <div class="ia-msg ia-bot ia-fallo">
      <p>${esc(msg)}</p>
      <button type="button" class="btn btn-outline btn-sm"
              onclick="closeModal('modalIA'); asignarAgente('')">
        <i class="fas fa-wand-magic-sparkles"></i> Asígnenme uno por zona
      </button>
      <a class="btn btn-ghost btn-sm" href="agentes.html">Ver todos</a>
    </div>`);
  const t = $('#iaTexto'); const b = $('#iaEnviar');
  if (t) { t.disabled = false; }
  if (b) { b.disabled = false; }
  hilo.scrollTop = hilo.scrollHeight;
}

/* El asistente ya entendió el caso. Falta lo único que él no puede deducir:
   dónde está el visitante. Se pide el CP y con eso ya se puede elegir. */
function cerrarConResumen() {
  const r = IA.resumen || {};
  const hilo = $('#iaHilo');
  const form = $('#iaForm');
  if (form) form.remove();

  if (r.para_el_cliente) pintarMensajeIA('bot', r.para_el_cliente);

  const etiquetas = (r.ramos || [])
    .map((k) => (RAMOS[k] || {}).label || k)
    .map((l) => `<span class="pill pill-sm">${esc(l)}</span>`).join('');

  hilo.insertAdjacentHTML('beforeend', `
    <div class="ia-cierre" id="iaCierre">
      ${etiquetas ? `<div class="ia-ramos">${etiquetas}</div>` : ''}
      <label class="form-label" for="iaCP">¿Cuál es tu código postal?</label>
      <div class="ia-cp-fila">
        <input class="form-input" id="iaCP" type="text" inputmode="numeric"
               maxlength="5" placeholder="44630" autocomplete="postal-code" />
        <button type="button" class="btn btn-acento" id="iaCPok">Buscar asesor</button>
      </div>
      <p class="ia-nota">Solo para encontrarte a alguien cerca. No pedimos tu
         nombre ni tu teléfono.</p>
      <div id="iaCPaviso"></div>
    </div>`);
  hilo.scrollTop = hilo.scrollHeight;

  const buscar = () => {
    const cp = $('#iaCP').value.trim();
    const aviso = $('#iaCPaviso');
    if (!esCP(cp)) { aviso.innerHTML = '<p class="imp-error">Son cinco dígitos, como 44630.</p>'; return; }
    const u = ubicarPorCP(cp);
    if (!u || !u.centro) {
      aviso.innerHTML = '<p class="imp-error">Ese código postal no es de Jalisco. Escríbenos por WhatsApp y lo vemos.</p>';
      return;
    }
    CP_BUSCADO = cp;
    UBICACION_CLIENTE = u.centro;
    mostrarCandidatosIA(u);
  };
  $('#iaCPok').addEventListener('click', buscar);
  $('#iaCP').addEventListener('keydown', (e) => { if (e.key === 'Enter') buscar(); });
  $('#iaCP').focus();
}

/* Tres opciones, no una. La landing del externo asigna a ciegas y el cliente
   no sabe ni a quién; aquí ve tres, con el porqué de cada uno, y elige. Que
   elija él es la diferencia entre un lead y un cliente que llega convencido. */
function mostrarCandidatosIA(lugar) {
  const ramo = (IA.resumen.ramos || [])[0] || '';
  const fuera = Boolean(lugar && !lugar.propia);
  const vistos = new Set();
  const tres = [];
  for (let i = 0; i < 12 && tres.length < 3; i++) {
    const e = elegirAgente({ ramo, ubicacion: UBICACION_CLIENTE, soloVideo: fuera });
    if (e && !vistos.has(e.agente.slug)) { vistos.add(e.agente.slug); tres.push(e); }
  }
  if (!tres.length) { falloIA('No encontramos a nadie con ese perfil.'); return; }

  const hilo = $('#iaHilo');
  $('#iaCierre').remove();
  hilo.insertAdjacentHTML('beforeend', `
    <div class="ia-candidatos">
      <p class="ia-candidatos-titulo">
        ${fuera
          ? `No hay asesor en ${esc(lugar.nombre)}, así que estos te atienden en línea:`
          : 'Estos tres te quedan bien. Elige con quién:'}
      </p>
      ${tres.map((c) => `
        <button type="button" class="ia-cand" data-slug="${esc(c.agente.slug)}">
          <img src="${esc(c.agente.foto)}" alt="${esc(c.agente.nombre)}" />
          <span class="ia-cand-info">
            <b>${esc(c.agente.nombre)}</b>
            <em>${esc(c.agente.titulo || '')}</em>
            <small>${esc(c.motivos.slice(0, 2).join(' · '))}</small>
          </span>
          <i class="fas fa-chevron-right"></i>
        </button>`).join('')}
    </div>`);
  hilo.scrollTop = hilo.scrollHeight;

  hilo.querySelectorAll('.ia-cand').forEach((b) => {
    b.addEventListener('click', () => elegirDesdeIA(b.dataset.slug));
  });
}

/* El puente entre el chat y la cita.

   El resumen viaja en sessionStorage y NO en la URL: en la URL quedaría en el
   historial del navegador, en los `Referer` que se mandan a terceros y en
   cualquier captura de pantalla. sessionStorage muere al cerrar la pestaña,
   que es exactamente la vida que debe tener. */
function elegirDesdeIA(slug) {
  try {
    sessionStorage.setItem('vaxti_ia', JSON.stringify({
      contexto: IA.resumen.resumen || '',
      ramos: IA.resumen.ramos || [],
      urgencia: IA.resumen.urgencia || 'normal',
      turnos: IA.turnos,
      slug,
    }));
  } catch (e) {
    // Modo privado o almacenamiento lleno: se sigue igual, el cliente tendrá
    // que contarlo otra vez. Peor sería no dejarlo agendar.
    console.warn('No se pudo guardar el contexto del asistente:', e.message);
  }
  location.href = `perfil.html?a=${encodeURIComponent(slug)}&ia=1`;
}

/* Lo recoge perfil.html. Devuelve null si no es para este agente: sin esa
   comprobación, el contexto de una consulta de autos se pegaría a la cita del
   siguiente agente que el visitante mirara. */
function contextoIAGuardado(slug) {
  try {
    const raw = sessionStorage.getItem('vaxti_ia');
    if (!raw) return null;
    const d = JSON.parse(raw);
    return d && d.slug === slug ? d : null;
  } catch { return null; }
}

function limpiarContextoIA() {
  try { sessionStorage.removeItem('vaxti_ia'); } catch { /* nada que borrar */ }
}

/* ===========================================================================
   36. El asistente en modo demostración

   POR QUÉ EXISTE
   Decisión de Paco (2-sep-2026): enseñarle el asistente al Director sin pagar
   la API hasta que él lo apruebe. Razonable — la conversación real cuesta por
   uso y todavía no hay nadie que la haya aprobado.

   CÓMO SE ENCIENDE Y SE APAGA — no hay interruptor que recordar
   El asistente intenta SIEMPRE hablar con el servidor de verdad. Solo cuando
   responde 404 (función no desplegada) o 503 (desplegada pero sin API key) se
   pasa al guion, y lo recuerda para el resto de la sesión. El día que Paco
   despliegue la función, el asistente real toma el control solo. Es el mismo
   patrón que `DEMO` en la sección 3: se apaga en cuanto la pieza real existe.

   Un 429 o un fallo de red NO activan el guion: eso es un problema temporal
   del asistente real y hay que decirlo, no taparlo con respuestas de mentira.

   ⚠️ SE DICE QUE ES UNA DEMOSTRACIÓN, Y NO ES NEGOCIABLE
   El proyecto ya decidió que agendar en modo demo AVISA de que no se guardó
   en vez de fingir (CLAUDE.md §«Qué es demo y qué es real»). Fingir
   inteligencia sería peor: el Director podría creer que ya hay algo entrenado
   detrás y tomar decisiones sobre eso. La franja lo dice en la pantalla.

   QUÉ TAN LEJOS LLEGA EL GUION
   Reconoce los nueve ramos por las mismas palabras que ya usa el importador de
   cartera (`RAMO_SINONIMOS`), hace UNA pregunta de seguimiento del ramo
   principal y arma el resumen con lo que el visitante escribió. No entiende
   matices, no razona: reconoce palabras. Basta para enseñar el recorrido, y
   por eso no puede quedarse como la versión definitiva.
   =========================================================================== */

let IA_DEMO = false;   // se enciende sola al ver un 404/503

/* Pistas que solo usa el guion. NO se meten en `RAMO_SINONIMOS` a propósito:
   esa tabla la usa el importador de cartera para clasificar pólizas reales, y
   una póliza que diga «Sentra» en cualquier campo no debe convertirse en un
   ramo por eso. Aquí en cambio hacen falta, porque la gente no escribe «auto»:
   escribe la marca. Probado con el caso que trajo Paco —«tengo un Nissan
   Sentra 2022 sin seguro»—, donde la palabra «auto» no aparece por ningún lado. */
const IA_PISTAS = {
  auto: ['nissan', 'sentra', 'versa', 'march', 'chevrolet', 'aveo', 'onix',
         'volkswagen', 'vento', 'jetta', 'toyota', 'corolla', 'hilux', 'honda',
         'civic', 'mazda', 'kia', 'hyundai', 'ford', 'ranger', 'camioneta',
         'carro', 'coche', 'moto', 'placas', 'circular'],
  gastos_medicos: ['hospital', 'cirugia', 'cirugía', 'enferm', 'doctor',
                   'imss', 'operacion', 'operación', 'consulta'],
  hogar: ['departamento', 'depa', 'vivienda', 'sismo', 'temblor', 'inundacion'],
  empresarial: ['empleados', 'nomina', 'nómina', 'taller', 'bodega', 'local',
                'restaurante', 'obra'],
  educativo: ['universidad', 'universitario', 'carrera de mi', 'colegiatura'],
  retiro: ['jubilar', 'jubilarme', 'pensionarme', 'vejez'],
  ahorro: ['guardar dinero', 'invertir', 'rendimiento'],
  vida: ['fallezca', 'me pase algo', 'mi familia quede', 'herencia'],
  mascotas: ['perro', 'perrito', 'gato', 'gatito', 'cachorro', 'michi', 'lomito',
             'canino', 'felino', 'veterinar'],
};

/* Todos los ramos que menciona un texto, no solo el primero. `aRamo()` para en
   la primera coincidencia, y el caso típico —«un Sentra sin seguro y quiero
   gastos médicos»— tiene dos. */
function ramosMencionados(texto) {
  const n = normaliza(texto);
  const donde = {};   // ramo -> posición de su primera mención

  const anotar = (ramo, ops) => {
    for (const o of ops) {
      const i = n.indexOf(o);
      if (i >= 0 && (donde[ramo] === undefined || i < donde[ramo])) donde[ramo] = i;
    }
  };
  for (const [ramo, ops] of Object.entries(RAMO_SINONIMOS)) anotar(ramo, ops);
  for (const [ramo, pistas] of Object.entries(IA_PISTAS))    anotar(ramo, pistas);

  /* Se ordena por DÓNDE aparece cada uno en el texto, no por el orden de las
     tablas. Antes salían primero los detectados por sinónimo y después los
     detectados por pista, así que «tengo un Nissan Sentra sin seguro y quiero
     gastos médicos» preguntaba por los gastos médicos primero y dejaba el
     coche para el final — justo al revés de como lo contó el visitante. */
  return Object.keys(donde).sort((a, b) => donde[a] - donde[b]);
}

/* Las preguntas de cada ramo, EN ORDEN. Son las mismas que el prompt del
   servidor le pide al modelo, para que la demostración se parezca a lo que va
   a pasar de verdad y no prometa otra cosa. Si se cambian aquí, cambiarlas
   también en `supabase/functions/asistente/index.ts` — si no, el día que se
   encienda la IA real preguntaría MENOS que la demostración, que es el peor
   sitio para descubrir una diferencia.

   Van de dos en dos a propósito. Tres preguntas ya se sienten cuestionario, y
   lo que falte lo pregunta el agente en la cita: para eso es la cita.

   La EDAD sí se pregunta —en seguros define casi todo— pero nombre, teléfono
   y correo NO: eso solo se pide al agendar, y solo al agente que se eligió. */
const IA_PREGUNTA = {
  auto: [
    '¿Qué coche es? Marca, modelo y año.',
    '¿Ya trae seguro o se te venció?',
  ],
  gastos_medicos: [
    '¿Sería para ti solo o también para tu familia?',
    '¿Qué edad tienen los que entrarían en la póliza?',
  ],
  vida: [
    '¿Quién depende de ti económicamente hoy?',
    '¿Qué edad tienes?',
  ],
  hogar: [
    '¿La casa es tuya o rentas?',
    '¿En qué zona está y de cuántas recámaras?',
  ],
  empresarial: [
    '¿A qué se dedica el negocio?',
    '¿Cuántos empleados son, más o menos?',
  ],
  educativo: [
    '¿Qué edad tiene tu hijo o hija?',
    '¿En cuántos años entraría a la universidad?',
  ],
  fianzas: [
    '¿Qué tipo de fianza te piden: cumplimiento, anticipo, vicios ocultos?',
    '¿Para qué contrato o trámite es?',
  ],
  ahorro: [
    '¿En cuántos años pensarías usar ese dinero?',
    '¿Es para una meta concreta o para tenerlo guardado?',
  ],
  retiro: [
    '¿Qué edad tienes hoy?',
    '¿A qué edad te gustaría dejar de trabajar?',
  ],
  mascotas: [
    '¿Es perro o gato, y qué edad tiene?',
    '¿Has tenido que llevarlo al veterinario por algo serio?',
  ],
};

/* Dos redacciones del mismo ramo, y hacen falta las dos: el mensaje de cierre
   se lo lee el CLIENTE («tu auto») y el resumen lo lee el AGENTE («su auto»).
   La primera versión reutilizaba una sola lista y salía «El cliente busca un
   seguro para tu auto», mezclando las dos personas en la misma frase. */
const IA_CIERRE = {
  auto:           { tu: 'un seguro para tu auto',      su: 'un seguro de auto' },
  gastos_medicos: { tu: 'gastos médicos',              su: 'gastos médicos' },
  vida:           { tu: 'un seguro de vida',           su: 'un seguro de vida' },
  hogar:          { tu: 'protección para tu casa',     su: 'protección para su casa' },
  empresarial:    { tu: 'cobertura para tu negocio',   su: 'cobertura para su negocio' },
  educativo:      { tu: 'un plan educativo',           su: 'un plan educativo' },
  fianzas:        { tu: 'una fianza',                  su: 'una fianza' },
  ahorro:         { tu: 'un plan de ahorro',           su: 'un plan de ahorro' },
  retiro:         { tu: 'un plan de retiro',           su: 'un plan de retiro' },
  mascotas:       { tu: 'un seguro para tu mascota',  su: 'un seguro de mascota' },
};

/* Responde como lo haría el servidor: mismo contrato (`texto` o `resumen`),
   para que `enviarAlAsistente()` no tenga que saber cuál de los dos le habló.

   Es SIN ESTADO: recibe la conversación entera y deduce en qué punto va. Así
   no hay que sincronizar un contador con lo que se ve en pantalla, que es de
   donde salen los desajustes cuando alguien recarga o vuelve atrás. */
function respuestaDemoIA(mensajes) {
  const delVisitante = mensajes.filter((m) => m.role === 'user');
  const preguntasHechas = mensajes.filter((m) => m.role === 'assistant');
  const todo = delVisitante.map((m) => m.content).join(' ');
  const turno = delVisitante.length;

  /* Los ramos se fijan con el PRIMER mensaje que traiga alguno —el
     planteamiento— y no se recalculan después. Los mensajes siguientes son
     respuestas a preguntas, no temas nuevos, y tomarlas como tales desviaba la
     conversación: a «tengo un taller mecánico» seguido de «reparación de
     autos» le abría el ramo de autos y acababa preguntándole al mecánico qué
     coche tiene. */
  let ramos = [];
  let planteamiento = (delVisitante[0] || {}).content || '';
  for (const m of delVisitante) {
    const r = ramosMencionados(m.content);
    if (r.length) { ramos = r; planteamiento = m.content; break; }
  }

  /* Primer mensaje sin nada reconocible: no se puede preguntar por un coche a
     quien todavía no ha dicho que tiene uno. */
  if (turno === 1 && !ramos.length) {
    return {
      texto: 'Cuéntame un poco más: ¿es por un auto, por salud, por tu casa, '
           + 'por el negocio, o por ahorro y retiro?',
    };
  }

  /* La cola de preguntas: las dos del ramo principal y, si mencionó un segundo
     ramo, la primera de ese. El visitante que llega diciendo dos cosas espera
     que le pregunten por las dos. */
  const cola = [];
  (IA_PREGUNTA[ramos[0]] || []).forEach((p) => cola.push({ ramo: ramos[0], p }));
  if (ramos[1] && (IA_PREGUNTA[ramos[1]] || [])[0]) {
    cola.push({ ramo: ramos[1], p: IA_PREGUNTA[ramos[1]][0] });
  }

  /* Cuántas se han hecho ya. Se cuentan las preguntas reales del asistente, no
     los turnos: si el primer mensaje no traía ramo, hubo un turno que no
     preguntó nada de la cola. */
  const yaHechas = preguntasHechas.filter((m) => cola.some((c) => m.content.includes(c.p))).length;

  if (yaHechas < cola.length) {
    const siguiente = cola[yaHechas];
    if (yaHechas === 0) {
      const otros = ramos.length > 1
        ? ` Y también ${(IA_CIERRE[ramos[1]] || {}).tu || 'lo otro'}.`
        : '';
      return { texto: `Entendido.${otros} ${siguiente.p}` };
    }
    // A partir de la segunda, se enlaza con lo que acaba de decir en vez de
    // soltar la pregunta a secas, que se siente formulario.
    const enlaces = ['Perfecto.', 'Va.', 'Entiendo.'];
    return { texto: `${enlaces[yaHechas % enlaces.length]} ${siguiente.p}` };
  }

  /* Ya se preguntó todo: se cierra.

     El resumen empareja cada pregunta con lo que contestaron, en vez de pegar
     el texto corrido. Un agente que lee «Coche: Nissan Sentra 2022 · Seguro:
     se venció el mes pasado» llega preparado; uno que lee un párrafo pegado
     tiene que reconstruirlo él. */
  const finales = ramos.length ? ramos.slice(0, 2) : ['vida'];
  const paraTi  = finales.map((r) => (IA_CIERRE[r] || {}).tu || 'asesoría').join(' y ');
  const paraEl  = finales.map((r) => (IA_CIERRE[r] || {}).su || 'asesoría').join(' y ');

  const pares = [];
  cola.forEach((c) => {
    const i = mensajes.findIndex((m) => m.role === 'assistant' && m.content.includes(c.p));
    const respuesta = i >= 0 && mensajes[i + 1] && mensajes[i + 1].role === 'user'
      ? mensajes[i + 1].content.trim() : '';
    if (respuesta) pares.push(`${etiquetaPregunta(c.p)}: ${respuesta}`);
  });

  const detalle = pares.length ? ` ${pares.join(' · ')}.` : '';

  /* Se cita el mensaje donde PLANTEÓ el caso, no el primero a secas: quien
     empieza con «hola, no sé qué necesito» dejaba esa frase en el resumen del
     agente, que no dice nada de nada. */
  return {
    resumen: {
      ramos: finales,
      resumen: `El cliente busca ${paraEl}. Lo que dijo: «${planteamiento.slice(0, 180)}».${detalle}`,
      para_el_cliente: `Listo: necesitas ${paraTi}. Te busco quién lo maneja cerca de ti.`,
      urgencia: /venc|urge|ya se me|mañana|esta semana|pasado mañana|cuanto antes/i.test(todo)
        ? 'pronto' : 'normal',
    },
  };
}

/* Convierte la pregunta en una etiqueta corta para el resumen. Escribir
   «¿Qué coche es? Marca, modelo y año.: Nissan Sentra» sería ilegible. */
function etiquetaPregunta(p) {
  const mapa = [
    ['Qué coche', 'Coche'], ['Ya trae seguro', 'Seguro actual'],
    ['para ti solo', 'Para quién'], ['edad tienen los que', 'Edades'],
    ['depende de ti', 'Dependientes'], ['edad tienes hoy', 'Edad'],
    ['edad tienes', 'Edad'], ['casa es tuya', 'Casa'],
    ['qué zona está', 'Zona y tamaño'], ['se dedica el negocio', 'Giro'],
    ['Cuántos empleados', 'Empleados'], ['edad tiene tu hijo', 'Edad del hijo'],
    ['entraría a la universidad', 'Años para la universidad'],
    ['tipo de fianza', 'Tipo de fianza'], ['qué contrato', 'Contrato'],
    ['cuántos años pensarías', 'Plazo'], ['meta concreta', 'Destino'],
    ['dejar de trabajar', 'Edad de retiro'],
    ['perro o gato', 'Mascota'], ['al veterinario', 'Historial veterinario'],
  ];
  const hit = mapa.find(([clave]) => p.includes(clave));
  return hit ? hit[1] : 'Dato';
}

/* La franja. Se pone una sola vez y solo cuando ya se sabe que no hay servidor
   detrás — antes sería mentir en la otra dirección. */
function marcarAsistenteDemo() {
  const modal = $('#modalIA');
  if (!modal || modal.querySelector('.ia-demo-franja')) return;
  const legal = modal.querySelector('.ia-legal');
  if (!legal) return;
  legal.insertAdjacentHTML('beforebegin', `
    <p class="ia-demo-franja">
      <i class="fas fa-flask"></i>
      <b>Demostración.</b> Estas respuestas son de ejemplo, no hay una IA
      conectada todavía. El recorrido es el real: así se verá cuando se active.
    </p>`);
}

/* ===========================================================================
   37. Compartir — el botón de las páginas públicas y el del perfil

   En el celular abre el menú de compartir del propio teléfono, que ya sabe
   qué apps tiene instaladas la persona. En la computadora ese menú del
   sistema cambia mucho de un navegador a otro —y en algunos no existe—, así
   que sale uno propio: WhatsApp, Facebook, LinkedIn, correo y copiar enlace.

   El perfil lleva su botón junto a «Agendar» y «WhatsApp»; el resto de las
   páginas públicas, uno flotante encima del de WhatsApp. En recuperar.html
   no sale: su dirección lleva los tokens del enlace de recuperación. En el
   panel del agente está «Compartir mi perfil» (al final de esta sección); en
   el del Director no hay nada que compartir.

   QUÉ ENLACE SE COMPARTE —y por qué nunca `location.href`—:
   - Perfil: `perfil.html?a=<slug>` del agente que se ve. Si la dirección
     llegó sin `?a=`, la página enseña al primero de la lista, y compartir esa
     dirección mandaría a OTRO agente el día que cambie el orden.
   - Directorio: búsqueda, zona y ramo, y nada más. NUNCA `lat`, `lng` ni
     `cp`: «Cerca de mí» escribe en la URL la ubicación del visitante con
     cinco decimales —un metro de precisión—, y compartir eso sería mandarle
     a un grupo de WhatsApp dónde vive.
   - Todo lo demás: la página sola, sin consulta y sin `#`.

   La tarjeta que pinta WhatsApp al pegar el enlace (imagen, título y texto)
   no sale de aquí: sale de las etiquetas og: del <head> de cada página,
   porque el robot que la arma no ejecuta JavaScript.
   =========================================================================== */

const COMPARTIR_REDES = [
  { label: 'WhatsApp', icono: 'fab fa-whatsapp', clase: 'cmp-wa',
    href: (d) => `https://wa.me/?text=${encodeURIComponent(`${d.text} ${d.url}`)}` },
  { label: 'Facebook', icono: 'fab fa-facebook', clase: 'cmp-fb',
    href: (d) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(d.url)}` },
  { label: 'LinkedIn', icono: 'fab fa-linkedin', clase: 'cmp-in',
    href: (d) => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(d.url)}` },
  { label: 'Correo', icono: 'fas fa-envelope', clase: 'cmp-mail',
    href: (d) => `mailto:?subject=${encodeURIComponent(d.title)}&body=${encodeURIComponent(`${d.text}\n\n${d.url}`)}` },
];

let MENU_COMPARTIR = null;   // { el, ancla } mientras el menú está abierto

function datosCompartir() {
  const base = location.origin + location.pathname;
  const marca = CONFIG.MARCA || document.title;

  if (PERFIL && $('#perfilRoot')) {
    const a = PERFIL;
    const donde = [a.zona, a.ciudad].filter(Boolean).join(', ');
    return {
      title: `${a.nombre} — ${marca}`,
      // Vale lo mismo si lo manda un cliente que si lo manda el propio agente.
      text: `Te comparto el perfil de ${a.nombre} en ${marca}${donde ? ` (${donde})` : ''}. ` +
            'Ahí puedes ver sus reseñas y agendar una asesoría sin costo:',
      url: `${base}?a=${encodeURIComponent(a.slug)}`,
    };
  }

  if ($('#dirGrid')) {
    // Los filtros de AHORA, no los de la URL con la que se llegó: el visitante
    // pudo cambiarlos después, y lo que comparte es la lista que está viendo.
    const p = new URLSearchParams();
    if (FILTROS.q && !esCP(FILTROS.q)) p.set('q', FILTROS.q);
    if (FILTROS.zona) p.set('zona', FILTROS.zona);
    if (FILTROS.ramo) p.set('ramo', FILTROS.ramo);
    const ramo = (RAMOS[FILTROS.ramo] || {}).label || '';
    const titulo = (ramo || FILTROS.zona)
      ? `Agentes${ramo ? ` de ${ramo}` : ''}${FILTROS.zona ? ` en ${FILTROS.zona}` : ''} — ${marca}`
      : document.title;
    return { title: titulo, text: titulo, url: base + (p.toString() ? `?${p}` : '') };
  }

  return { title: document.title, text: document.title, url: base };
}

function compartir(btn, d = datosCompartir()) {
  const tactil = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  if (navigator.share && tactil) {
    navigator.share(d).catch((err) => {
      // Cerrar el menú del teléfono sin elegir nada no es un error. Cualquier
      // otro fallo —un navegador que lo anuncia y luego no lo deja usar—
      // cae al menú propio en vez de dejar el botón muerto.
      if (!err || err.name !== 'AbortError') abrirMenuCompartir(btn, d);
    });
    return;
  }
  if (MENU_COMPARTIR && MENU_COMPARTIR.ancla === btn) { cerrarMenuCompartir(); return; }
  abrirMenuCompartir(btn, d);
}

function abrirMenuCompartir(btn, d) {
  cerrarMenuCompartir();
  const menu = document.createElement('div');
  menu.className = 'cmp-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Compartir');
  // El correo sin target: con _blank, Chrome deja una pestaña vacía abierta.
  menu.innerHTML = '<p class="cmp-menu-titulo">Compartir</p>' +
    COMPARTIR_REDES.map((r) => {
      const h = r.href(d);
      const nueva = h.startsWith('http') ? ' target="_blank" rel="noopener"' : '';
      return `<a role="menuitem" class="${r.clase}" href="${esc(h)}"${nueva}>
        <i class="${r.icono}"></i>${r.label}</a>`;
    }).join('') +
    '<button type="button" role="menuitem" class="cmp-copiar"><i class="fas fa-link"></i>Copiar enlace</button>';
  document.body.appendChild(menu);

  MENU_COMPARTIR = { el: menu, ancla: btn };
  btn.setAttribute('aria-expanded', 'true');
  posicionarMenuCompartir();

  menu.querySelector('.cmp-copiar').addEventListener('click', () => {
    copiarEnlace(d.url);
    cerrarMenuCompartir();
  });
  $$('a', menu).forEach((a) => a.addEventListener('click', () => setTimeout(cerrarMenuCompartir, 0)));
  // Con teclado se entra directo a la primera opción.
  menu.querySelector('a, button').focus({ preventScroll: true });
}

/* Debajo del botón si cabe (el del perfil está arriba); si no, encima (el
   flotante está pegado al borde inferior). Del lado en que esté el botón.
   Se recalcula al hacer scroll: el menú va con position:fixed y sin esto se
   quedaría flotando donde se abrió mientras su botón se va. */
function posicionarMenuCompartir() {
  if (!MENU_COMPARTIR) return;
  const { el, ancla } = MENU_COMPARTIR;
  const r = ancla.getBoundingClientRect();
  if (r.bottom < 0 || r.top > window.innerHeight) { cerrarMenuCompartir(); return; }
  const w = el.offsetWidth, h = el.offsetHeight;
  const top = (r.bottom + 8 + h <= window.innerHeight) ? r.bottom + 8 : r.top - h - 8;
  const left = (r.left + r.width / 2 < window.innerWidth / 2) ? r.left : r.right - w;
  el.style.top  = `${Math.max(8, top)}px`;
  el.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, left))}px`;
}

function cerrarMenuCompartir(devolverFoco) {
  if (!MENU_COMPARTIR) return;
  const { el, ancla } = MENU_COMPARTIR;
  MENU_COMPARTIR = null;
  el.remove();
  ancla.setAttribute('aria-expanded', 'false');
  if (devolverFoco) ancla.focus({ preventScroll: true });
}

async function copiarEnlace(url) {
  try {
    await navigator.clipboard.writeText(url);
    showToast('Enlace copiado', 'success');
  } catch (e) {
    // Sin permiso de portapapeles: el método viejo, que casi siempre pasa.
    const t = document.createElement('textarea');
    t.value = url;
    t.setAttribute('readonly', '');
    t.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.appendChild(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { /* nada */ }
    t.remove();
    // Si ni eso, se enseña el enlace para copiarlo a mano.
    showToast(ok ? 'Enlace copiado' : url, ok ? 'success' : 'info');
  }
}

function initCompartir() {
  // El menú se cierra al hacer clic fuera o con Esc. Con scroll no: sigue a
  // su botón, y solo se cierra si el botón sale de la pantalla.
  document.addEventListener('click', (e) => {
    if (!MENU_COMPARTIR) return;
    if (MENU_COMPARTIR.el.contains(e.target) || MENU_COMPARTIR.ancla.contains(e.target)) return;
    cerrarMenuCompartir();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && MENU_COMPARTIR) cerrarMenuCompartir(true);
  });
  // En fase de captura sobre el documento, no en `window`: en los paneles lo
  // que se desplaza es el contenedor de la sección, y ese scroll no sube.
  document.addEventListener('scroll', posicionarMenuCompartir, { capture: true, passive: true });
  window.addEventListener('resize', posicionarMenuCompartir);

  // El botón flotante. El perfil ya trae el suyo en la barra de acciones.
  const b = document.body;
  if (b.classList.contains('panel-page') || $('#perfilRoot') || $('#recCaja')) return;

  let grupo = $('.float-btns');
  if (!grupo) {
    grupo = document.createElement('div');
    grupo.className = 'float-btns';
    b.appendChild(grupo);
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'float-btn float-btn-compartir';
  btn.setAttribute('aria-label', 'Compartir esta página');
  btn.setAttribute('aria-expanded', 'false');
  btn.title = 'Compartir';
  btn.innerHTML = '<i class="fas fa-share-nodes"></i>';
  btn.addEventListener('click', () => compartir(btn));
  grupo.insertBefore(btn, grupo.firstChild);

  // Portada en el celular: el buscador cae a la altura de los flotantes y
  // este botón le tapaba el «Buscar» nada más abrir. Se aparta solo mientras
  // de verdad lo tapa —en qué teléfono pasa depende de su alto, así que se
  // mide— y vuelve en cuanto el buscador sigue de largo.
  const buscador = $('#searchForm');
  if (buscador) {
    let pendiente = false;
    const revisar = () => {
      pendiente = false;
      const f = btn.getBoundingClientRect(), s = buscador.getBoundingClientRect();
      const tapa = f.width > 0 && f.bottom > s.top && f.top < s.bottom &&
                   f.right > s.left && f.left < s.right;
      btn.classList.toggle('sobre-el-buscador', tapa);
      if (tapa && MENU_COMPARTIR && MENU_COMPARTIR.ancla === btn) cerrarMenuCompartir();
    };
    const pedir = () => { if (!pendiente) { pendiente = true; requestAnimationFrame(revisar); } };
    window.addEventListener('scroll', pedir, { passive: true });
    window.addEventListener('resize', pedir);
    // El hero se arma después de esto y empuja el buscador hacia abajo.
    if ('ResizeObserver' in window) new ResizeObserver(pedir).observe(document.body);
    pedir();
  }
}

/* ── «Compartir mi perfil» — panel del agente ──

   El enlace sale del slug del agente de la sesión, resuelto contra la
   dirección del panel: vale igual en github.io que en un dominio propio.

   Solo si su perfil está PUBLICADO. Si el Director lo ocultó o lo suspendió,
   perfil.html no lo encuentra y el enlace no llevaría a él: se le dice, en
   vez de dejarlo mandar un enlace que no sirve.

   Se mira en SU FILA (`estaPublicado`), y NO buscándolo en `AGENTES`: en
   los paneles `AGENTES` se lee con la sesión, y el RLS le devuelve al agente
   su propia fila aunque esté oculto, así que ahí se encontraría siempre. */
const AVISO_SIN_PUBLICAR = 'Tu perfil no está publicado ahora mismo, así que el enlace ' +
                           'no llevaría a ti. Pregúntale a tu director.';

function miPerfilPublicado() {
  return estaPublicado(YO_AGENTE);
}

function datosMiPerfil() {
  const marca = CONFIG.MARCA || document.title;
  return {
    title: `${YO_AGENTE.nombre} — ${marca}`,
    // En primera persona: lo manda el propio agente.
    text: `Te comparto mi perfil en ${marca}. Ahí puedes ver las reseñas de mis clientes ` +
          'y agendar una asesoría conmigo sin costo:',
    url: new URL(`perfil.html?a=${encodeURIComponent(YO_AGENTE.slug)}`, location.href).href,
  };
}

function compartirMiPerfil(btn) {
  if (!miPerfilPublicado()) { showToast(AVISO_SIN_PUBLICAR, 'error'); return; }
  compartir(btn, datosMiPerfil());
}

function copiarMiPerfil() {
  if (!miPerfilPublicado()) { showToast(AVISO_SIN_PUBLICAR, 'error'); return; }
  copiarEnlace(datosMiPerfil().url);
}

/* La tarjeta de «Mi día». Va arriba porque ahí aterriza el agente, y en el
   celular —donde trabaja— la barra lateral con su botón no se ve. */
function tarjetaMiPerfil() {
  if (!miPerfilPublicado()) {
    return `
      <section class="admin-card pa-mi-enlace sin-publicar">
        <i class="fas fa-eye-slash pa-mi-enlace-ico" aria-hidden="true"></i>
        <div class="pa-mi-enlace-txt">
          <strong>Tu perfil no está publicado ahora mismo</strong>
          <span>Los clientes no lo ven en el sitio, y un enlace no llevaría a ti.
            Si no sabes por qué, pregúntale a tu director.</span>
        </div>
      </section>`;
  }
  const url = datosMiPerfil().url;
  return `
    <section class="admin-card pa-mi-enlace">
      <i class="fas fa-share-nodes pa-mi-enlace-ico" aria-hidden="true"></i>
      <div class="pa-mi-enlace-txt">
        <strong>Comparte tu perfil</strong>
        <a href="${esc(url)}" target="_blank" rel="noopener">${esc(url.replace(/^https?:\/\//, ''))}</a>
        <span>Mándalo a tus clientes o ponlo en tus redes: las citas que agenden desde ahí te llegan aquí.</span>
      </div>
      <div class="pa-mi-enlace-acciones">
        <button type="button" class="btn btn-acento btn-sm" onclick="compartirMiPerfil(this)" aria-expanded="false">
          <i class="fas fa-share-nodes"></i> Compartir mi perfil</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="copiarMiPerfil()">
          <i class="fas fa-link"></i> Copiar enlace</button>
      </div>
    </section>`;
}
