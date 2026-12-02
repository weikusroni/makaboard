/**
 * Excalidraw lädt Schriften erst, wenn sie gebraucht werden. Text, der vorher angelegt wird, bricht mit der
 * Ersatzschrift um und läuft später über den Rand. Deshalb vor dem Einfügen von fertigem Text warten, bis
 * Excalidraw die Schriften angemeldet hat, und sie dann laden.
 */
const SAMPLE = "AaBbÄäÖöÜüß 0123?!";
const FAMILIES = ["Excalifont", "Nunito"];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function registered(): boolean {
  const families = new Set<string>();
  document.fonts.forEach((face) => families.add(face.family.replace(/["']/g, "")));
  return FAMILIES.every((f) => families.has(f));
}

export async function boardFontsReady(): Promise<void> {
  for (let i = 0; i < 40 && !registered(); i++) await sleep(50);
  try {
    await Promise.all([document.fonts.load(`22px "Excalifont"`, SAMPLE), document.fonts.load(`20px "Nunito"`, SAMPLE)]);
  } catch {
    // Ohne Schrift geht es trotzdem weiter – höchstens mit etwas anderem Zeilenumbruch
  }
}
