# Notion-Sync und Daily Plan einrichten

Die App schreibt einen Eintrag pro Tag in deine Notion-Datenbank und aktualisiert
ihn, statt einen zweiten anzulegen. Zusätzlich liest sie einen **Daily Plan**
(Seite oder Aufgaben-Datenbank) und zeigt ihn auf dem Startbildschirm unter
„Heute“ sowie optional unter „Zeit zurückholen“.

Datenbank-ID: `42f4102de7f4816b8423d155a67bdac9`

## 1. Integration und Token

1. Öffne https://www.notion.so/profile/integrations und lege eine interne
   Integration an, zum Beispiel „Social Media Killer“. Als Zugriff reicht
   „Inhalt lesen und aktualisieren“ (Read content, Update content, Insert
   content).
2. Kopiere den Token (beginnt mit `secret_` oder `ntn_`).
3. Öffne die Datenbank in Notion, tippe oben rechts auf „…“ → „Verbinden“
   (bzw. „Connections“) und wähle deine Integration. Ohne diesen Schritt
   meldet die App „Seite oder Datenbank nicht gefunden“.
4. Öffne in der App „Einstellungen“ → „Notion“, füge den Token ein und
   tippe auf „Token speichern“.
5. Tippe auf „Verbindung testen“. Danach auf „Jetzt synchronisieren“.

Der Token bleibt nur auf diesem Gerät (lokaler Speicher der App). Er wird
nicht geloggt und nicht in eine Sicherung geschrieben. Die App synchronisiert
einmal pro Tag automatisch den heutigen Eintrag und auf Knopfdruck alle Tage.

## 2. Tag protokollieren (Spalten)

Die App schreibt in die **vorhandenen** Spalten deiner Datenbank. Den Namen
der Titel-Spalte liest sie aus dem Schema (bei dir „Tag“).

| Spalte | Inhalt |
|--------|--------|
| Tag (Titel) | `2026-12-18` |
| Datum | derselbe Tag als Datum |
| Social-Media-Zeit (Min) | Minuten in überwachten Apps |
| Limit (Min) | Summe der Gruppenlimits des Tages |
| Unter Limit | Haken, wenn die genutzte Zeit im erlaubten Rahmen blieb |
| Verdient (Min) | verdiente Minuten gesamt (Training, manuell, Lernen, Mathe, Mails) |
| Geborgt (Min) | geborgte Minuten |
| Schulden (Min) | Schulden, die an dem Tag abgingen |
| Manuell (Min) **neu** | Minuten aus dem manuellen Zähler |
| Vietnamesisch richtig **neu** | richtige Antworten im Kurs |
| Liegestütze, Kniebeugen, Klimmzüge | Wiederholungen des Tages |
| Geöffnet | Öffnungen überwachter Apps |
| Doch nicht | Öffnungen, die nicht durchgegangen wurden |
| Party (Min) | Party-Zeit des Tages |
| Späteste Uhrzeit | letzte Uhrzeit in einer überwachten App (Text) |
| Serie (Tage) | laufende Serie bis zu diesem Tag |
| Notiz | letzter „Warum?“-Grund des Tages |

„Stimmung“ (Auswahl gut/okay/schwer) lässt die App unberührt; dafür gibt es
in der App noch keine Eingabe.

Neue Spalten legt die App **nur** für „Manuell (Min)“ und „Vietnamesisch
richtig“ an, wenn sie fehlen. Ältere Namen wie „Genutzt“, „Verdient“,
„Geborgt“ oder „Manuell“ werden nie als Duplikat angelegt. Fehlt eine
vorhandene Spalte oder hat sie einen anderen Typ, lässt die App sie in Ruhe
und schreibt nur die passenden Spalten.

## 3. Daily Plan lesen

Unter „Einstellungen“ → „Notion“ → „Daily Plan“ fügst du einen Notion-Link
oder eine 32-stellige ID ein. **Wichtig:** Öffne die Seite oder Datenbank in
Notion und teile sie mit deiner Integration: oben rechts „…“ → „Verbindungen“
→ deine Integration. Sonst antwortet Notion mit „nicht gefunden“.

Die App erkennt zwei Arten von Quellen:

- **Seite:** Liest alle Blöcke der Seite (mit Seitenumbruch) und zeigt
  Überschriften, Absätze und To-do-Punkte. Ein Tipp auf ein To-do hakt es in
  Notion ab (`PATCH /v1/blocks/{id}` mit `to_do.checked`).
- **Datenbank mit Aufgaben:** Fragt die Datenbank nach heutigen Aufgaben
  (`POST /v1/databases/{id}/query`) und zeigt offene Aufgaben von heute
  zuerst. Die Spalten für „erledigt“ (Checkbox oder Status) und „Datum“ kannst
  du eintragen; leer heißt: die App sucht sie im Schema. Ein Tipp setzt die
  Aufgabe auf erledigt (`PATCH /v1/pages/{id}`).

Ein Link mit `?v=` wird als Datenbank erkannt, ein Link mit `?p=` als Seite.
Bei einer reinen ID probiert die App zuerst die Datenbank und sonst die Seite.

Auf dem Startbildschirm erscheint dann die Karte **„Heute“**:

- höchstens 5 Punkte, „Alle anzeigen“ öffnet die ganze Liste,
- der letzte Stand wird lokal zwischengespeichert und funktioniert offline,
  mit Uhrzeit des letzten Updates („Stand …“),
- aktualisiert wird beim App-Start, beim Zurückkehren in die App
  (höchstens alle 10 Minuten) und per Ziehen nach unten oder „Aktualisieren“,
- Fehler erscheinen als eine ruhige Zeile; die App blockiert nie.

## 4. Daily Plan unter „Zeit zurückholen“

Unter „Zeit zurückholen“ am Sperrbild gibt es optional „Aufgabe aus Notion
erledigen“ (einschaltbar unter „Daily Plan“):

- Es werden die offenen Aufgaben aus dem lokalen Cache angezeigt.
- Ein Tipp schreibt das Abhaken nach Notion. Minuten gibt es **nur**, wenn
  Notion die Änderung bestätigt.
- Pro Aufgabe zahlt sie einmal am Tag: Standard 3 Minuten (`planBonus`),
  höchstens 15 Minuten am Tag (`planMaxMinutes`).
- Offline ist der Knopf grau mit kurzem Grund. Nur das Öffnen der Notion-App
  gibt keine Minuten mehr.

## 5. Sicherung

Der Daily-Plan-Link, die Spaltennamen und die Gutschrift-Einstellungen stehen
in der Sicherung (Einstellungen). Der Notion-Token und das Google-Token sind
nie in einer Sicherung.
