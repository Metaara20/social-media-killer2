# Notion-Sync einrichten

Die App schreibt einen Eintrag pro Tag in eine Notion-Datenbank. Ein Tag
wird aktualisiert, nicht doppelt angelegt.

Datenbank-ID: `42f4102de7f4816b8423d155a67bdac9`

1. Öffne https://www.notion.so/profile/integrations und lege eine interne
   Integration an, zum Beispiel „Social Media Killer“. Als Zugriff reicht
   „Inhalt lesen und aktualisieren“ (Read content, Update content, Insert
   content).
2. Kopiere den Token (beginnt mit `secret_` oder `ntn_`).
3. Öffne die Datenbank in Notion, tippe oben rechts auf „…“ → „Verbinden“
   und wähle deine Integration. Ohne diesen Schritt meldet die App
   „Datenbank nicht gefunden“.
4. Öffne in der App „Einstellungen“ → „Notion“, füge den Token ein und
   tippe auf „Token speichern“.
5. Tippe auf „Verbindung testen“. Danach auf „Jetzt synchronisieren“.

Was die App schreibt:

| Spalte | Inhalt |
|--------|--------|
| Titel (erste Spalte) | `2026-12-17` |
| Datum | derselbe Tag als Datum |
| Genutzt | Minuten in überwachten Apps |
| Verdient | verdiente Minuten gesamt |
| Geborgt | geborgte Minuten |
| Manuell | Minuten aus dem manuellen Zähler |
| Vietnamesisch richtig | richtige Antworten im Kurs |
| Notiz | letzter „Warum?“-Grund des Tages |

Fehlende Spalten legt die App beim ersten Sync selbst an. Vorhandene Spalten
mit einem anderen Typ lässt sie in Ruhe.

Der Token bleibt nur auf diesem Gerät (lokaler Speicher der App). Er wird
nicht geloggt und nicht in eine Sicherung geschrieben. Die App synchronisiert
einmal pro Tag automatisch den heutigen Eintrag und auf Knopfdruck alle Tage.
