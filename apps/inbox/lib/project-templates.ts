/**
 * The checklists a project starts from.
 *
 * Copied into project_items when a project is made, so editing a template
 * here never rewrites a checklist somebody has already ticked half of.
 *
 * Every line is in English and in Spanish, written for the person holding
 * the phone: short, one thing to do, and the help says how. The Spanish is
 * the way the crews speak it, not a dictionary rendering.
 */

export type Phase = "pre" | "during" | "post";
export type ProjectType = "new_construction" | "rehab" | "maintenance";

export type TemplateItem = {
  key: string;
  phase: Phase;
  en: string;
  es: string;
  help_en?: string;
  help_es?: string;
  photo?: boolean;
};

export type Template = {
  id: string;
  type: ProjectType;
  en: string;
  es: string;
  items: TemplateItem[];
};

export const TYPE_LABEL: Record<ProjectType, { en: string; es: string }> = {
  new_construction: { en: "New Construction", es: "Construcción nueva" },
  rehab: { en: "Rehab", es: "Remodelación" },
  maintenance: { en: "Maintenance", es: "Mantenimiento" },
};

export const PHASE_LABEL: Record<Phase, { en: string; es: string }> = {
  pre: { en: "Pre-work", es: "Antes del trabajo" },
  during: { en: "In progress", es: "En curso" },
  post: { en: "Close-out", es: "Cierre" },
};

const PHOTO_HELP_EN =
  "Stand in a corner of the room. Hold the phone upright at waist height. "
  + "Take one photo toward the opposite corner, then move to the next corner.";
const PHOTO_HELP_ES =
  "Párate en una esquina del cuarto. Sostén el teléfono vertical, a la altura de la cintura. "
  + "Toma una foto hacia la esquina opuesta y pasa a la siguiente esquina.";

/* ---------------------------------------------------------- shared lines */

const KEY: TemplateItem = {
  key: "key", phase: "pre",
  en: "Key located", es: "Llave encontrada",
  help_en: "Find the key. It is usually in the mailbox. Write down where it was.",
  help_es: "Busca la llave. Casi siempre está en el buzón. Anota dónde estaba.",
};
const BEFORE: TemplateItem = {
  key: "before_photos", phase: "pre", photo: true,
  en: "Before photos, every room and outside", es: "Fotos de antes, cada cuarto y afuera",
  help_en: PHOTO_HELP_EN, help_es: PHOTO_HELP_ES,
};
const UTILITIES: TemplateItem = {
  key: "utilities", phase: "pre",
  en: "Power and water: on or off?", es: "Luz y agua: ¿prendidas o apagadas?",
  help_en: "Check the breaker box and the water at the meter. Say what you found.",
  help_es: "Revisa la caja de breakers y el agua en el medidor. Di lo que encontraste.",
};
const HAZARDS: TemplateItem = {
  key: "hazards", phase: "pre", photo: true,
  en: "Anything unsafe?", es: "¿Algo peligroso?",
  help_en: "Soft floors, mould, wiring, wasps, broken steps. Take a photo of each one.",
  help_es: "Pisos blandos, moho, cables, avispas, escalones rotos. Toma una foto de cada cosa.",
};
const MEASURE: TemplateItem = {
  key: "measure", phase: "pre",
  en: "Measure every room", es: "Medir cada cuarto",
  help_en: "Length, width and ceiling height. Windows and doors too.",
  help_es: "Largo, ancho y altura del techo. También ventanas y puertas.",
};
const SCOPE: TemplateItem = {
  key: "scope", phase: "pre",
  en: "Scope of work by trade", es: "Trabajo por oficio",
  help_en: "Say what needs doing, room by room. A voice note is fine.",
  help_es: "Di lo que hay que hacer, cuarto por cuarto. Una nota de voz está bien.",
};
const MATERIALS: TemplateItem = {
  key: "materials", phase: "pre",
  en: "Materials list", es: "Lista de materiales",
  help_en: "What has to be bought. Check the warehouse first.",
  help_es: "Lo que hay que comprar. Revisa el almacén primero.",
};
const BUDGET: TemplateItem = {
  key: "budget", phase: "pre",
  en: "Budget approved", es: "Presupuesto aprobado",
  help_en: "Cade or Sam approves the budget in the app.",
  help_es: "Cade o Sam aprueban el presupuesto en la aplicación.",
};
const DAILY: TemplateItem = {
  key: "progress_photos", phase: "during", photo: true,
  en: "Progress photos at the end of each day", es: "Fotos del avance al final de cada día",
  help_en: PHOTO_HELP_EN, help_es: PHOTO_HELP_ES,
};
const AFTER: TemplateItem = {
  key: "after_photos", phase: "post", photo: true,
  en: "After photo for every before photo", es: "Foto de después por cada foto de antes",
  help_en: PHOTO_HELP_EN + " Stand where you stood for the before photo.",
  help_es: PHOTO_HELP_ES + " Párate donde estabas para la foto de antes.",
};
const YARD: TemplateItem = {
  key: "yard", phase: "post", photo: true,
  en: "Yard cleared, debris hauled off", es: "Patio limpio, escombros retirados",
};
const GRASS: TemplateItem = {
  key: "grass", phase: "post", en: "Grass cut", es: "Césped cortado",
};
const WASH: TemplateItem = {
  key: "power_wash", phase: "post", photo: true,
  en: "Power wash: needed or done?", es: "Lavado a presión: ¿hace falta o ya se hizo?",
  help_en: "Look for green or black on the siding and skirting, mostly on the north side.",
  help_es: "Busca verde o negro en las paredes y el faldón, sobre todo del lado norte.",
};
const SAFETY_TEST: TemplateItem = {
  key: "safety_test", phase: "post",
  en: "Smoke detectors, CO detector and GFCIs tested", es: "Detectores de humo, de CO y GFCI probados",
  help_en: "Press the test button on each one. Replace any that do not sound.",
  help_es: "Aprieta el botón de prueba de cada uno. Cambia los que no suenen.",
};
const SYSTEMS: TemplateItem = {
  key: "systems", phase: "post",
  en: "Lights, outlets, HVAC, water heater, no leaks", es: "Luces, enchufes, aire, calentador, sin fugas",
};
const LOCKS: TemplateItem = {
  key: "locks", phase: "post",
  en: "Every door and window locks", es: "Todas las puertas y ventanas cierran con llave",
};
const CLEAN: TemplateItem = {
  key: "clean", phase: "post", en: "Deep clean done", es: "Limpieza profunda hecha",
};
const LEFTOVERS: TemplateItem = {
  key: "leftovers", phase: "post",
  en: "Unused materials back to the warehouse", es: "Material sobrante devuelto al almacén",
};
const KEY_BACK: TemplateItem = {
  key: "key_back", phase: "post",
  en: "Key back where it belongs", es: "Llave devuelta a su lugar",
  help_en: "Usually the mailbox. Write down where you left it.",
  help_es: "Casi siempre el buzón. Anota dónde la dejaste.",
};
const FINAL_VIDEO: TemplateItem = {
  key: "final_video", phase: "post", photo: true,
  en: "Final walk-through video", es: "Video final recorriendo la casa",
  help_en: "Walk slowly through every room and outside. One video.",
  help_es: "Camina despacio por cada cuarto y por afuera. Un solo video.",
};

/* ---------------------------------------------------------- templates */

export const TEMPLATES: Template[] = [
  {
    id: "turn", type: "maintenance", en: "Turn (between tenants)", es: "Preparar entre inquilinos",
    items: [
      KEY, BEFORE, UTILITIES, HAZARDS, MEASURE, SCOPE, MATERIALS, BUDGET,
      DAILY,
      AFTER, YARD, GRASS, WASH, SAFETY_TEST, SYSTEMS, LOCKS, CLEAN, LEFTOVERS,
      { key: "meters", phase: "post", photo: true,
        en: "Meter readings, water and electric", es: "Lectura de medidores, agua y luz" },
      { key: "listing_photos", phase: "post", photo: true,
        en: "Listing photos taken", es: "Fotos para el anuncio tomadas" },
      KEY_BACK, FINAL_VIDEO,
    ],
  },
  {
    id: "repair", type: "maintenance", en: "Repair or replacement", es: "Reparación o reemplazo",
    items: [
      KEY, BEFORE, HAZARDS, SCOPE, MATERIALS, BUDGET,
      DAILY,
      { key: "old_equipment", phase: "post", photo: true,
        en: "Photo of the label on anything replaced", es: "Foto de la etiqueta de lo que se cambió",
        help_en: "Model, serial number and size. The water heater, the HVAC unit, the appliance.",
        help_es: "Modelo, número de serie y tamaño. El calentador, el aire, el electrodoméstico." },
      AFTER, YARD, SYSTEMS, LEFTOVERS, KEY_BACK,
    ],
  },
  {
    id: "rehab", type: "rehab", en: "Rehab", es: "Remodelación",
    items: [
      KEY, BEFORE, UTILITIES, HAZARDS, MEASURE, SCOPE,
      { key: "permit", phase: "pre", en: "Permit needed?", es: "¿Hace falta permiso?",
        help_en: "Electrical, plumbing, structural or roof work usually needs one.",
        help_es: "Trabajo eléctrico, de plomería, estructura o techo casi siempre lo necesita." },
      MATERIALS, BUDGET,
      DAILY,
      { key: "inspection", phase: "during", en: "Inspections booked and passed", es: "Inspecciones agendadas y aprobadas" },
      AFTER, YARD, GRASS, WASH, SAFETY_TEST, SYSTEMS, LOCKS, CLEAN, LEFTOVERS,
      { key: "listing_photos", phase: "post", photo: true,
        en: "Listing photos taken", es: "Fotos para el anuncio tomadas" },
      KEY_BACK, FINAL_VIDEO,
    ],
  },
  {
    id: "new_home", type: "new_construction", en: "New home set-up", es: "Instalación de casa nueva",
    items: [
      { key: "site", phase: "pre", photo: true, en: "Site photos before delivery", es: "Fotos del lote antes de la entrega" },
      { key: "permit", phase: "pre", en: "Permits pulled", es: "Permisos sacados" },
      { key: "utilities_ready", phase: "pre", en: "Water, sewer or septic, and power ready",
        es: "Agua, drenaje o séptico, y luz listos" },
      BUDGET,
      { key: "delivery", phase: "during", photo: true, en: "Home delivered, photos of every side",
        es: "Casa entregada, fotos de cada lado" },
      { key: "blocking", phase: "during", photo: true, en: "Blocking and leveling done", es: "Bloques y nivelación hechos" },
      { key: "tie_downs", phase: "during", photo: true, en: "Tie-downs installed", es: "Anclajes instalados" },
      { key: "hookups", phase: "during", photo: true, en: "Utilities hooked up", es: "Servicios conectados" },
      { key: "skirting", phase: "during", photo: true, en: "Skirting installed", es: "Faldón instalado" },
      { key: "steps", phase: "during", photo: true, en: "Steps and handrails", es: "Escalones y pasamanos" },
      DAILY,
      { key: "inspection", phase: "post", en: "Final inspection passed", es: "Inspección final aprobada" },
      SAFETY_TEST, SYSTEMS, LOCKS, YARD, CLEAN,
      { key: "listing_photos", phase: "post", photo: true,
        en: "Listing photos taken", es: "Fotos para el anuncio tomadas" },
      KEY_BACK, FINAL_VIDEO,
    ],
  },
];

export const templateById = (id: string): Template | undefined =>
  TEMPLATES.find((t) => t.id === id);

/** The rows a new project's checklist starts with. */
export function itemsFor(template: Template, projectId: string) {
  const order: Phase[] = ["pre", "during", "post"];
  return order.flatMap((phase) =>
    template.items.filter((i) => i.phase === phase).map((i, n) => ({
      project_id: projectId,
      phase,
      sort: n,
      key: i.key,
      label_en: i.en,
      label_es: i.es,
      help_en: i.help_en ?? null,
      help_es: i.help_es ?? null,
      needs_photo: Boolean(i.photo),
    })));
}
