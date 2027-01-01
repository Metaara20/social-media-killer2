import { DEFAULT_SETTINGS } from "./store";
import type { Settings } from "./types";

/**
 * The settings, grouped the way a person looks for them. One list for the
 * settings page, its search and the global search: the page renders one row
 * per entry and carries `data-setting-id` so a search result can jump to it.
 */

export type SettingsGroupId =
  | "wichtig"
  | "apps"
  | "training"
  | "lernen"
  | "notion"
  | "sicherheit"
  | "party"
  | "aussehen"
  | "daten"
  | "ueber";

export interface SettingsGroupDef {
  id: SettingsGroupId;
  title: string;
  desc: string;
}

export interface SettingEntry {
  id: string;
  group: SettingsGroupId;
  title: string;
  desc: string;
  keywords: string[];
  keys: (keyof Settings)[];
}

/** The order and wording of the groups on the settings page. */
export const SETTINGS_GROUPS: SettingsGroupDef[] = [
  {
    id: "wichtig",
    title: "Wichtig",
    desc: "Die wichtigsten Grenzen: Schuldenlimit, Tor, Wege und Nachtsperre.",
  },
  {
    id: "apps",
    title: "Apps & Gruppen",
    desc: "Welche Apps überwacht werden und wie viel Zeit jede Gruppe bekommt.",
  },
  {
    id: "training",
    title: "Training",
    desc: "Wie viel Zeit eine Wiederholung zahlt und wie die Kamera zählt.",
  },
  {
    id: "lernen",
    title: "Lernen",
    desc: "Der Vietnamesisch-Kurs, Erinnerungen und die Stimme.",
  },
  {
    id: "notion",
    title: "Notion & Google",
    desc: "Notion-Sync, Spalten und der Daily Plan.",
  },
  {
    id: "sicherheit",
    title: "Sicherheit",
    desc: "PIN, Pausen, Wartezeiten und der Wächter.",
  },
  {
    id: "party",
    title: "Party",
    desc: "Wie viele Partys pro Woche erlaubt sind.",
  },
  {
    id: "aussehen",
    title: "Aussehen & Startseite",
    desc: "Farbschema und was auf der Startseite zu sehen ist.",
  },
  {
    id: "daten",
    title: "Daten",
    desc: "Sicherung, Zurücksetzen und die Zahlen der Wochenbilanz.",
  },
  {
    id: "ueber",
    title: "Über",
    desc: "Version, APK und Diagnose.",
  },
];

/** One entry per option. `keys` links the entry to the saved settings. */
export const SETTING_ENTRIES: SettingEntry[] = [
  // ------------------------------------------------------------- Wichtig
  {
    id: "maxDebt",
    group: "wichtig",
    title: "Maximale Schulden",
    desc: "So viele Minuten darfst du dir leihen. Mehr als jetzt wird erst nach 30 Sekunden wirksam.",
    keywords: ["schulden", "borgen", "limit", "debt", "borrow", "maxdebt"],
    keys: ["maxDebt"],
  },
  {
    id: "openPause",
    group: "wichtig",
    title: "Tor beim Öffnen zeigen",
    desc: "Ist das Tor aus, öffnen sich die überwachten Apps ohne Pause.",
    keywords: ["tor", "pause", "öffnen", "gate", "open"],
    keys: ["openPause"],
  },
  {
    id: "sessionMinutes",
    group: "wichtig",
    title: "Tor erneut nach",
    desc: "So lange darf eine Sitzung laufen, bevor das Tor wiederkommt.",
    keywords: ["tor", "intervall", "sitzung", "session", "interval"],
    keys: ["sessionMinutes"],
  },
  {
    id: "pauseSkipMinutes",
    group: "wichtig",
    title: "Kurz zurück: kein Tor",
    desc: "Wer innerhalb dieser Minuten zurückkommt, sieht das Tor nicht noch einmal.",
    keywords: ["tor", "zurück", "skip", "pause"],
    keys: ["pauseSkipMinutes"],
  },
  {
    id: "whyEnabled",
    group: "wichtig",
    title: "Frage nach dem Warum",
    desc: "Nach einem geschafften Weg fragt die App nach deinem Grund.",
    keywords: ["warum", "why", "frage", "grund"],
    keys: ["whyEnabled"],
  },
  {
    id: "gateWayBreath",
    group: "wichtig",
    title: "Tief atmen",
    desc: "Der Weg „Tief atmen“ erscheint am Tor.",
    keywords: ["tor", "atmen", "weg", "breath"],
    keys: ["gateWays"],
  },
  {
    id: "gateWayMath",
    group: "wichtig",
    title: "5 Rechenaufgaben",
    desc: "Der Weg „Kopfrechnen“ erscheint am Tor.",
    keywords: ["tor", "rechnen", "mathe", "math", "weg"],
    keys: ["gateWays"],
  },
  {
    id: "gateWayVocab",
    group: "wichtig",
    title: "Vietnamesisch (3 Wörter)",
    desc: "Der Weg mit drei Vokabeln erscheint am Tor.",
    keywords: ["tor", "vokabeln", "vietnamesisch", "vocab", "weg"],
    keys: ["gateWays"],
  },
  {
    id: "gateWayMail",
    group: "wichtig",
    title: "E-Mails aufräumen (mit Google)",
    desc: "Der Weg „E-Mails aufräumen“ erscheint am Tor, wenn Google verbunden ist.",
    keywords: ["tor", "mail", "mails", "google", "weg"],
    keys: ["gateWays"],
  },
  {
    id: "quietEnabled",
    group: "wichtig",
    title: "Nachts gesperrt",
    desc: "In der Nacht ist alles gesperrt, auch mit Borgen.",
    keywords: ["nacht", "nachtsperre", "lock", "night", "bedtime", "quiet"],
    keys: ["quietEnabled"],
  },
  {
    id: "nightWindow",
    group: "wichtig",
    title: "Nachtfenster",
    desc: "Von wann bis wann die Nachtsperre gilt.",
    keywords: ["nacht", "uhrzeit", "night", "window", "zeit"],
    keys: ["quietStart", "quietStartMinute", "quietEnd", "quietEndMinute"],
  },
  {
    id: "schoolEnabled",
    group: "wichtig",
    title: "Schulzeit komplett gesperrt",
    desc: "Sperrt die Apps auch in der Schulzeit.",
    keywords: ["schule", "schulzeit", "school"],
    keys: ["schoolEnabled"],
  },
  {
    id: "schoolWindow",
    group: "wichtig",
    title: "Schulzeit-Fenster",
    desc: "Von wann bis wann die Schulzeit gilt.",
    keywords: ["schule", "uhrzeit", "school", "window"],
    keys: ["schoolStart", "schoolStartMinute", "schoolEnd", "schoolEndMinute"],
  },
  {
    id: "mathKinds",
    group: "wichtig",
    title: "Rechen-Arten",
    desc: "Jede eingeschaltete Art kann in einer Runde vorkommen.",
    keywords: ["rechnen", "mathe", "arten", "math", "kinds"],
    keys: ["mathKinds"],
  },
  {
    id: "mathDifficulty",
    group: "wichtig",
    title: "Schwierigkeit",
    desc: "Wie groß die Zahlen beim Kopfrechnen sind.",
    keywords: ["rechnen", "mathe", "schwer", "math", "difficulty"],
    keys: ["mathDifficulty"],
  },
  {
    id: "mathSeconds",
    group: "wichtig",
    title: "Länge einer Runde",
    desc: "So lange dauert eine Runde Kopfrechnen.",
    keywords: ["rechnen", "mathe", "runde", "math", "seconds"],
    keys: ["mathSeconds"],
  },
  {
    id: "mathPerCorrect",
    group: "wichtig",
    title: "Richtige für eine Minute",
    desc: "So viele richtige Antworten geben eine Minute.",
    keywords: ["rechnen", "mathe", "gutschrift", "math"],
    keys: ["mathPerCorrect"],
  },
  {
    id: "mathMaxMinutes",
    group: "wichtig",
    title: "Kopfrechnen höchstens am Tag",
    desc: "So viele Minuten das Kopfrechnen am Tag gutschreiben darf.",
    keywords: ["rechnen", "mathe", "grenze", "math", "max"],
    keys: ["mathMaxMinutes"],
  },
  {
    id: "mathRepeatWrong",
    group: "wichtig",
    title: "Falsche Antwort wiederholen",
    desc: "An: dieselbe Aufgabe bleibt nach einem Fehler stehen.",
    keywords: ["rechnen", "mathe", "fehler", "math", "wrong"],
    keys: ["mathRepeatWrong"],
  },

  // ------------------------------------------------------------- Apps
  {
    id: "groups",
    group: "apps",
    title: "Apps und Gruppen",
    desc: "Welche Apps überwacht werden und wie viel Zeit jede Gruppe gibt.",
    keywords: ["apps", "gruppen", "limit", "guard", "groups"],
    keys: ["groups"],
  },
  {
    id: "budget",
    group: "apps",
    title: "Tagesbudget (Website)",
    desc: "Freie Bildschirmzeit pro Tag im Browser. In der Android-App zählen nur die Gruppenlimits.",
    keywords: ["budget", "limit", "website", "web", "zeit"],
    keys: ["budget"],
  },

  // ------------------------------------------------------------- Training
  {
    id: "perRepPushup",
    group: "training",
    title: "Liegestütze: Minuten pro Wiederholung",
    desc: "So viele Minuten zahlt eine Liegestütz.",
    keywords: ["liegestütze", "training", "rate", "pushup", "reps"],
    keys: ["perRep"],
  },
  {
    id: "perRepSquat",
    group: "training",
    title: "Kniebeugen: Minuten pro Wiederholung",
    desc: "So viele Minuten zahlt eine Kniebeuge.",
    keywords: ["kniebeugen", "training", "rate", "squat"],
    keys: ["perRep"],
  },
  {
    id: "perRepPullup",
    group: "training",
    title: "Klimmzüge: Minuten pro Wiederholung",
    desc: "So viele Minuten zahlt ein Klimmzug.",
    keywords: ["klimmzüge", "training", "rate", "pullup"],
    keys: ["perRep"],
  },
  {
    id: "manualMaxMinutes",
    group: "training",
    title: "Manuelles Training: Tagesgrenze",
    desc: "So viele Minuten du am Tag manuell eintragen darfst.",
    keywords: ["manuell", "training", "grenze", "manual"],
    keys: ["manualMaxMinutes"],
  },
  {
    id: "pushupDepth",
    group: "training",
    title: "Liegestütz-Tiefe",
    desc: "Wie tief eine Liegestütz zählt (Kamera).",
    keywords: ["liegestütz", "tiefe", "kamera", "depth"],
    keys: ["pushupDepth"],
  },
  {
    id: "manualCount",
    group: "training",
    title: "Manuelles Zählen erlauben",
    desc: "Standardmäßig zählt nur die Kamera.",
    keywords: ["zählen", "manuell", "kamera", "count"],
    keys: ["manualCount"],
  },

  // ------------------------------------------------------------- Lernen
  {
    id: "learnEnabled",
    group: "lernen",
    title: "Vietnamesisch-Kurs",
    desc: "Kurze Einheiten für den Alltag. Ändert nichts am Zeitkonto.",
    keywords: ["lernen", "vietnamesisch", "kurs", "learn"],
    keys: ["learnEnabled"],
  },
  {
    id: "learnNewPerDay",
    group: "lernen",
    title: "Neue Wörter pro Tag",
    desc: "So viele neue Wörter kommen jeden Tag dazu.",
    keywords: ["lernen", "wörter", "vokabeln", "neu", "learn"],
    keys: ["learnNewPerDay"],
  },
  {
    id: "learnReminderHour",
    group: "lernen",
    title: "Tägliche Erinnerung",
    desc: "Uhrzeit der leisen Erinnerung an den Kurs.",
    keywords: ["erinnerung", "lernen", "uhrzeit", "reminder"],
    keys: ["learnReminderHour"],
  },
  {
    id: "weeklySummary",
    group: "lernen",
    title: "Wochenrückblick am Sonntag",
    desc: "Eine leise Nachricht mit der Zeit der letzten sieben Tage.",
    keywords: ["woche", "rückblick", "sonntag", "summary", "weekly"],
    keys: ["weeklySummary"],
  },
  {
    id: "weeklySummaryHour",
    group: "lernen",
    title: "Sonntags um",
    desc: "Uhrzeit des Wochenrückblicks.",
    keywords: ["woche", "sonntag", "uhrzeit", "weekly"],
    keys: ["weeklySummaryHour"],
  },
  {
    id: "learnTtsRate",
    group: "lernen",
    title: "Sprechtempo",
    desc: "Wie schnell die vietnamesische Stimme spricht.",
    keywords: ["lernen", "stimme", "tempo", "tts", "speech"],
    keys: ["learnTtsRate"],
  },
  {
    id: "learnVocabAlt",
    group: "lernen",
    title: "Drei fällige Vokabeln auf dem Sperrbild",
    desc: "Statt der fünf freien Wörter zeigt die Alternative drei fällige Wörter.",
    keywords: ["vokabeln", "sperrbild", "lernen", "vocab", "lock"],
    keys: ["learnVocabAlt"],
  },
  {
    id: "resetLearn",
    group: "lernen",
    title: "Lernfortschritt zurücksetzen",
    desc: "Löscht Boxen, fällige Tage und die Lern-Serie. Am Zeitkonto ändert das nichts.",
    keywords: ["lernen", "löschen", "reset", "fortschritt"],
    keys: [],
  },

  // ------------------------------------------------------------- Notion
  {
    id: "notionToken",
    group: "notion",
    title: "Notion-Token",
    desc: "Verbindet die App mit Notion. Der Token bleibt nur auf diesem Gerät.",
    keywords: ["notion", "token", "sync"],
    keys: [],
  },
  {
    id: "notionColumns",
    group: "notion",
    title: "Notion-Spalten",
    desc: "Diese Spalten schreibt die App in deine Datenbank.",
    keywords: ["notion", "spalten", "columns"],
    keys: [],
  },
  {
    id: "notionPlan",
    group: "notion",
    title: "Daily Plan Link",
    desc: "Link zu einer Notion-Seite oder Aufgaben-Datenbank.",
    keywords: ["notion", "plan", "daily", "aufgaben", "todo"],
    keys: ["notionPlan"],
  },
  {
    id: "notionPlanDoneProp",
    group: "notion",
    title: "Erledigt-Spalte",
    desc: "Name der Spalte, die „erledigt“ bedeutet. Leer heißt: automatisch.",
    keywords: ["notion", "erledigt", "spalte", "done"],
    keys: ["notionPlanDoneProp"],
  },
  {
    id: "notionPlanDateProp",
    group: "notion",
    title: "Datum-Spalte",
    desc: "Name der Datum-Spalte. Leer heißt: automatisch.",
    keywords: ["notion", "datum", "spalte", "date"],
    keys: ["notionPlanDateProp"],
  },
  {
    id: "planWay",
    group: "notion",
    title: "Aufgabe unter „Zeit zurückholen“",
    desc: "Notion-Aufgaben werden am Sperrbild als Weg angeboten.",
    keywords: ["notion", "aufgabe", "zeit", "task"],
    keys: ["planWay"],
  },
  {
    id: "planBonus",
    group: "notion",
    title: "Minuten pro bestätigter Aufgabe",
    desc: "So viele Minuten gibt eine abgehakte Aufgabe.",
    keywords: ["notion", "aufgabe", "minuten", "bonus"],
    keys: ["planBonus"],
  },
  {
    id: "planMaxMinutes",
    group: "notion",
    title: "Tageslimit für Notion-Aufgaben",
    desc: "So viele Minuten Aufgaben zählen am Tag höchstens.",
    keywords: ["notion", "aufgabe", "limit", "max"],
    keys: ["planMaxMinutes"],
  },
  {
    id: "planTaskMinutes",
    group: "notion",
    title: "Zeit pro Aufgabe",
    desc: "Jede Aufgabe kann eigene Minuten geben.",
    keywords: ["notion", "aufgabe", "zeit", "task"],
    keys: ["planTaskMinutes"],
  },
  {
    id: "googleAccount",
    group: "notion",
    title: "Google",
    desc: "E-Mail-Zugriff für „E-Mails aufräumen“. Bleibt derzeit verborgen.",
    keywords: ["google", "mail", "gmail"],
    keys: [],
  },

  // ------------------------------------------------------------- Sicherheit
  {
    id: "pin",
    group: "sicherheit",
    title: "PIN",
    desc: "Schützt das Erhöhen von Limits, das Entfernen von Apps und die Sperre.",
    keywords: ["pin", "sicherheit", "schutz"],
    keys: ["pin"],
  },
  {
    id: "intentLimit",
    group: "sicherheit",
    title: "Absichtsfrage & Mini-Limit",
    desc: "Fragt bei jedem Öffnen nach dem Grund und setzt ein kleines Limit.",
    keywords: ["absicht", "frage", "limit", "intent"],
    keys: ["intentLimit"],
  },
  {
    id: "pauseOpenSeconds",
    group: "sicherheit",
    title: "Atmen beginnt bei",
    desc: "So viele Sekunden atmet das Tor beim Öffnen zuerst.",
    keywords: ["atmen", "tor", "öffnen", "pause", "wait"],
    keys: ["pauseOpenSeconds"],
  },
  {
    id: "breakEvery",
    group: "sicherheit",
    title: "Atempause beim Nutzen",
    desc: "Nach dieser Zeit ununterbrochener Nutzung läuft die Atempause.",
    keywords: ["atempause", "pause", "break", "atmen"],
    keys: ["breakEvery"],
  },
  {
    id: "pauseBaseSeconds",
    group: "sicherheit",
    title: "Erste Atempause",
    desc: "So lange dauert die Atempause am Anfang.",
    keywords: ["atempause", "pause", "base"],
    keys: ["pauseBaseSeconds"],
  },
  {
    id: "pauseMaxSeconds",
    group: "sicherheit",
    title: "Obergrenze der Atempause",
    desc: "So lange dauert eine Atempause höchstens.",
    keywords: ["atempause", "pause", "max"],
    keys: ["pauseMaxSeconds"],
  },
  {
    id: "pauseStepSeconds",
    group: "sicherheit",
    title: "Schritt pro Stufe",
    desc: "So viele Sekunden kommen pro Stufe dazu.",
    keywords: ["atempause", "pause", "step"],
    keys: ["pauseStepSeconds"],
  },
  {
    id: "pauseResetMinutes",
    group: "sicherheit",
    title: "Pause beginnt neu nach",
    desc: "Nach dieser Zeit ohne überwachte App beginnt die Stufe neu.",
    keywords: ["pause", "reset", "neu"],
    keys: ["pauseResetMinutes"],
  },
  {
    id: "afterBreath",
    group: "sicherheit",
    title: "Nach der Atempause",
    desc: "Ob die Auswahl kommt, direkt weitergeht oder erst eine Aufgabe kommt.",
    keywords: ["pause", "atmen", "after", "breath"],
    keys: ["afterBreath"],
  },
  {
    id: "borrowWaitSeconds",
    group: "sicherheit",
    title: "Wartezeit ab dem 3. Borgen",
    desc: "So lange wartest du vor dem dritten Borgen am Tag.",
    keywords: ["borgen", "wartezeit", "borrow", "wait"],
    keys: ["borrowWaitSeconds"],
  },
  {
    id: "reason",
    group: "sicherheit",
    title: "Dein Satz",
    desc: "Er steht auf dem Sperrbild und in der Pause.",
    keywords: ["warum", "satz", "reason", "sperrbild"],
    keys: ["reason"],
  },
  {
    id: "vocab",
    group: "sicherheit",
    title: "Alternativen: fünf Wörter",
    desc: "Diese Wörter werden bei „Langeweile“ angeboten.",
    keywords: ["wörter", "alternativen", "vocab"],
    keys: ["vocab"],
  },
  {
    id: "altBonus",
    group: "sicherheit",
    title: "Gutschrift pro Alternative",
    desc: "So viele Minuten gibt eine Alternative. Atmen gibt immer 0 Min.",
    keywords: ["gutschrift", "alternative", "bonus"],
    keys: ["altBonus"],
  },
  {
    id: "accountReset",
    group: "sicherheit",
    title: "Konto zurücksetzen",
    desc: "Löscht geborgte Minuten und Schulden. Training und Statistik bleiben.",
    keywords: ["konto", "schulden", "reset"],
    keys: [],
  },
  {
    id: "guard",
    group: "sicherheit",
    title: "Android-Wächter",
    desc: "Berechtigungen, Status und Start des Wächters.",
    keywords: ["wächter", "guard", "android", "rechte"],
    keys: [],
  },
  {
    id: "lockImage",
    group: "sicherheit",
    title: "Sperrbild",
    desc: "Eigenes Bild für das Sperrbild. Bleibt auf diesem Gerät.",
    keywords: ["sperrbild", "bild", "lock", "image"],
    keys: [],
  },

  // ------------------------------------------------------------- Party
  {
    id: "partyMaxPerWeek",
    group: "party",
    title: "Partys pro Woche",
    desc: "So viele Partys erlaubt die Regel pro Woche. 0 heißt aus.",
    keywords: ["party", "woche", "max", "feiern"],
    keys: ["partyMaxPerWeek"],
  },

  // ------------------------------------------------------------- Aussehen
  {
    id: "theme",
    group: "aussehen",
    title: "Farbschema",
    desc: "Dunkel, hell oder wie das Handy eingestellt ist.",
    keywords: ["aussehen", "farbe", "design", "theme", "light", "dark"],
    keys: ["theme"],
  },
  {
    id: "homeCards",
    group: "aussehen",
    title: "Karten auf der Startseite",
    desc: "Schalte Karten ein oder aus und ändere die Reihenfolge.",
    keywords: ["startseite", "home", "karten", "reihenfolge", "order", "cards"],
    keys: ["homeOrder", "homeHidden"],
  },
  {
    id: "homeTiles",
    group: "aussehen",
    title: "Kacheln auf der Startseite",
    desc: "Wähle bis zu vier kleine Kacheln.",
    keywords: ["startseite", "home", "kacheln", "tiles"],
    keys: ["homeTiles"],
  },
  {
    id: "homeCalm",
    group: "aussehen",
    title: "Ruhiger Modus",
    desc: "Zeigt nur Ring, Heute und die zwei großen Knöpfe.",
    keywords: ["ruhig", "startseite", "home", "calm", "minimal"],
    keys: ["homeCalm"],
  },
  {
    id: "goalEnabled",
    group: "aussehen",
    title: "Serie auf der Startseite zeigen",
    desc: "Das Ziel ist jeden Tag dasselbe: unter deinem eigenen Limit bleiben.",
    keywords: ["serie", "ziel", "streak", "goal", "startseite"],
    keys: ["goalEnabled"],
  },
  {
    id: "jokerEnabled",
    group: "aussehen",
    title: "Joker-Tag: ein verpasster Tag pro Woche",
    desc: "Der erste Tag über dem Limit in einer Woche bricht die Serie nicht.",
    keywords: ["joker", "serie", "streak", "woche", "tag"],
    keys: ["jokerEnabled"],
  },

  // ------------------------------------------------------------- Daten
  {
    id: "backup",
    group: "daten",
    title: "Sicherung",
    desc: "Speichert Einstellungen, Tage, Training und Lernen als JSON-Datei.",
    keywords: ["sicherung", "backup", "export", "import"],
    keys: [],
  },
  {
    id: "resetToday",
    group: "daten",
    title: "Heute zurücksetzen",
    desc: "Löscht den heutigen Tag.",
    keywords: ["heute", "zurücksetzen", "reset"],
    keys: [],
  },
  {
    id: "eraseAll",
    group: "daten",
    title: "Alles löschen",
    desc: "Löscht Training und Statistik auf diesem Gerät.",
    keywords: ["löschen", "alles", "reset", "erase"],
    keys: [],
  },
  {
    id: "baselineMinutes",
    group: "daten",
    title: "Dein Schnitt vor der App",
    desc: "Bildschirmzeit pro Tag vor der App, für die Wochenbilanz.",
    keywords: ["wochenbilanz", "schnitt", "vergleich", "baseline"],
    keys: ["baselineMinutes"],
  },
  {
    id: "episodeMinutes",
    group: "daten",
    title: "Eine Folge deiner Serie",
    desc: "Länge einer Folge, für den Vergleich in der Wochenbilanz.",
    keywords: ["wochenbilanz", "folge", "serie", "episode"],
    keys: ["episodeMinutes"],
  },

  // ------------------------------------------------------------- Über
  {
    id: "apk",
    group: "ueber",
    title: "App installieren oder aktualisieren",
    desc: "Die APK liegt direkt auf der Seite – kein Release, keine Quellcode-Datei.",
    keywords: ["update", "apk", "version", "install"],
    keys: [],
  },
  {
    id: "debug",
    group: "ueber",
    title: "Diagnose (Wächter)",
    desc: "Zeigt Zahlen und Prüfungen des Wächters.",
    keywords: ["diagnose", "debug", "wächter"],
    keys: [],
  },
];

const ENTRY_BY_ID = new Map(SETTING_ENTRIES.map((entry) => [entry.id, entry]));

export function entryById(id: string): SettingEntry | undefined {
  return ENTRY_BY_ID.get(id);
}

export function entriesOfGroup(group: SettingsGroupId): SettingEntry[] {
  return SETTING_ENTRIES.filter((entry) => entry.group === group);
}

const haystack = (entry: SettingEntry): string =>
  `${entry.title} ${entry.desc} ${entry.keywords.join(" ")}`.toLowerCase();

/**
 * Local, instant filter: every word of the query must appear in the title,
 * the description or the keywords. An empty query matches nothing.
 */
export function searchSettings(query: string): SettingEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return SETTING_ENTRIES.filter((entry) => {
    const text = haystack(entry);
    return words.every((word) => text.includes(word));
  });
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, index) => sameValue(value, b[index]));
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of keys) {
      if (!sameValue(left[key], right[key])) return false;
    }
    return true;
  }
  return false;
}

/** True when any linked setting differs from its default. */
export function isSettingChanged(settings: Settings, entry: SettingEntry): boolean {
  return entry.keys.some((key) => !sameValue(settings[key], DEFAULT_SETTINGS[key]));
}

/** A deep copy, so a reset never hands out the default object itself. */
function copy<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

/**
 * The plain default values for all keys a group owns. The caller decides
 * which ones need the PIN or the waiting time before they are written.
 */
export function defaultsForGroup(group: SettingsGroupId, _settings?: Settings): Partial<Settings> {
  const keys = new Set<keyof Settings>();
  for (const entry of entriesOfGroup(group)) {
    for (const key of entry.keys) keys.add(key);
  }
  const patch: Record<string, unknown> = {};
  for (const key of keys) patch[key as string] = copy(DEFAULT_SETTINGS[key]);
  return patch as Partial<Settings>;
}
