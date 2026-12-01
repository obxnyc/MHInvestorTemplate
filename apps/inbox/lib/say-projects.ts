import type { Lang } from "./say";

/**
 * The words on the project screens, in English and Spanish.
 *
 * Kept apart from the clock's own list (say.ts) so neither grows a second
 * copy of the other. Spanish as the crews speak it.
 */
export const P = {
  projects:        { en: "Projects", es: "Proyectos" },
  newProject:      { en: "New project", es: "Proyecto nuevo" },
  noProjects:      { en: "No open projects.", es: "No hay proyectos abiertos." },
  loading:         { en: "Loading…", es: "Cargando…" },
  couldNotLoad:    { en: "Could not load. Check your signal and try again.",
                     es: "No se pudo cargar. Revisa tu señal e inténtalo otra vez." },
  tryAgain:        { en: "Try again", es: "Intentar otra vez" },

  key:             { en: "Key", es: "Llave" },
  keyWhere:        { en: "Where is the key?", es: "¿Dónde está la llave?" },
  confirmedBy:     { en: "Confirmed by {name}, {when}", es: "Confirmado por {name}, {when}" },
  notConfirmed:    { en: "Not confirmed yet", es: "Sin confirmar" },
  change:          { en: "Change", es: "Cambiar" },
  save:            { en: "Save", es: "Guardar" },
  cancel:          { en: "Cancel", es: "Cancelar" },

  step:            { en: "Step {n} of {total}", es: "Paso {n} de {total}" },
  doneNext:        { en: "Done, next step", es: "Listo, siguiente paso" },
  cantDo:          { en: "I can't do this step", es: "No puedo hacer este paso" },
  whyCant:         { en: "Why not? The office will see this.", es: "¿Por qué no? La oficina lo verá." },
  send:            { en: "Send", es: "Enviar" },
  allDone:         { en: "Every step is done.", es: "Todos los pasos están hechos." },
  allDoneBody:     { en: "The office will review and close the project.",
                     es: "La oficina lo revisará y cerrará el proyecto." },
  photosTaken:     { en: "{n} photos on this step", es: "{n} fotos en este paso" },
  photoFirst:      { en: "Take a photo first, or say why you can't.",
                     es: "Toma una foto primero, o di por qué no puedes." },

  camera:          { en: "Camera", es: "Cámara" },
  voiceNote:       { en: "Voice note", es: "Nota de voz" },
  help:            { en: "Help", es: "Ayuda" },
  callOffice:      { en: "Call office", es: "Llamar a la oficina" },
  noOfficePhone:   { en: "The office number has not been set yet.",
                     es: "El número de la oficina aún no está puesto." },

  whichRoom:       { en: "Which room?", es: "¿Qué cuarto?" },
  uploading:       { en: "Uploading… keep this screen open.", es: "Subiendo… deja esta pantalla abierta." },
  uploaded:        { en: "Saved.", es: "Guardado." },
  uploadFailed:    { en: "Did not upload: {why}", es: "No se subió: {why}" },

  tapToTalk:       { en: "Tap to talk", es: "Toca para hablar" },
  tapToStop:       { en: "Tap to stop", es: "Toca para parar" },
  listening:       { en: "Listening…", es: "Escuchando…" },
  noMic:           { en: "This phone will not let the app use the microphone.",
                     es: "Este teléfono no deja usar el micrófono." },
  notWritten:      { en: "Saved as a recording. The phone could not write it down.",
                     es: "Guardada como grabación. El teléfono no pudo escribirla." },
  orType:          { en: "Or type it here", es: "O escríbelo aquí" },
  sendNote:        { en: "Send note", es: "Enviar nota" },
  noteSent:        { en: "Sent to the office.", es: "Enviada a la oficina." },

  helpTitle:       { en: "How to do this", es: "Cómo hacerlo" },
  helpGeneral:     { en: "Do the step shown, then press the green button. If you are stuck, press Call office or send a voice note.",
                     es: "Haz el paso que aparece y luego aprieta el botón verde. Si no puedes, aprieta Llamar a la oficina o manda una nota de voz." },
  close:           { en: "Close", es: "Cerrar" },

  overview:        { en: "Overview", es: "Resumen" },
  stepByStep:      { en: "Step by step", es: "Paso a paso" },
  checklist:       { en: "Checklist", es: "Lista" },
  photos:          { en: "Photos & Video", es: "Fotos y video" },
  notes:           { en: "Voice Notes", es: "Notas de voz" },
  scope:           { en: "Scope of Work", es: "Trabajo a hacer" },
  measurements:    { en: "Measurements", es: "Medidas" },
  room:            { en: "Room", es: "Cuarto" },
  length:          { en: "Length (in)", es: "Largo (pulg)" },
  width:           { en: "Width (in)", es: "Ancho (pulg)" },
  ceiling:         { en: "Ceiling (in)", es: "Techo (pulg)" },
  addRoom:         { en: "Save room", es: "Guardar cuarto" },
  notAcknowledged: { en: "Not acknowledged", es: "Sin confirmar" },
} as const;

export type Key = keyof typeof P;

export function p(lang: Lang, key: Key, holes: Record<string, string | number> = {}): string {
  let s: string = P[key][lang];
  for (const [k, v] of Object.entries(holes)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
