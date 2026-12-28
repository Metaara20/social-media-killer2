# Der Ablauf am Tor

Es gibt genau einen Ablauf. Jede Einstellung ändert nur, **ob** ein Schritt
kommt, nie die Reihenfolge. Der Code dazu liegt in `src/lib/gateFlow.ts`
(reine Logik, getestet in `tests/gateFlow.test.ts`) und im Guard
(`GuardService.java`).

| Von      | Ereignis                 | Nach    | Bedeutung                              |
|----------|--------------------------|---------|----------------------------------------|
| idle     | ENTER / SESSION          | gate    | App wird geöffnet, oder N Minuten sind um |
| idle     | SKIP                     | idle    | Rückkehr in der Skip-Zeit, App ist frei |
| beliebig | LOCKED / EMPTY           | idle    | hat Vorrang, `locked` ist gesetzt      |
| gate     | SKIP                     | idle    | nur innerhalb `pauseSkipMinutes`        |
| gate     | CHOOSE_BREATH            | breathe | Weg 1                                  |
| gate     | CHOOSE_MATH              | math    | Weg 2                                  |
| gate     | CHOOSE_VOCAB             | vocab   | Weg 3, drei fällige Vokabeln           |
| gate     | CHOOSE_MAIL              | mail    | Weg 4, nur mit verbundenem Google      |
| breathe  | STEP_DONE                | why     | Weg geschafft                          |
| math     | STEP_DONE                | why     | Weg geschafft                          |
| vocab    | STEP_DONE                | why     | Weg geschafft                          |
| mail     | STEP_DONE                | why     | Weg geschafft                          |
| breathe  | STEP_CANCEL              | gate    | zurück zu den Wegen                    |
| math     | STEP_CANCEL              | gate    | zurück zu den Wegen                    |
| vocab    | STEP_CANCEL              | gate    | zurück zu den Wegen                    |
| mail     | STEP_CANCEL              | gate    | zurück zu den Wegen                    |
| why      | STEP_CANCEL              | gate    | zurück zu den drei Wegen               |
| why      | WHY_DONE / WHY_SKIP      | done    | die App ist frei                       |
| done     | ENTER / SESSION          | gate    | der nächste Besuch beginnt von vorn    |
| Schritt  | SCREEN_OFF / SCREEN_ON   | gleich  | ein laufender Schritt geht nie verloren |
| beliebig | RESET                    | idle    | merkt sich die Uhrzeit des Verlassens  |
| beliebig | unbekannt                | gleich  | nichts passiert                         |

## Die Schritte

### 1. Auslöser

Eine überwachte App kommt nach vorn, oder die Sitzung läuft N Minuten am
Stück (einstellbar, Standard 10). Kommt die Person innerhalb von
`pauseSkipMinutes` (Standard 5) zurück, geht es ohne Tor weiter. Nur die
Home-Taste und diese kurze Rückkehr sind erlaubt.

### 2. Vorrang

Die Nachtsperre, die Schulzeit und ein leeres Konto kommen vor allem anderen.
Dann erscheint das Sperrbild mit „Zeit zurückholen“. Es gibt keinen Durchgang.

### 3. Das Tor

Immer derselbe Bildschirm mit derselben Reihenfolge: Titel „Bevor du …“,
die Restzeit und die Wege.

- **Tief atmen** — die Atem-Animation, Stufe wie bisher. Mit der Einstellung
  „Atmen + Aufgabe“ (Standard an) kommt eine kleine Rechenaufgabe dazu.
- **5 Rechenaufgaben** — Plus, Minus, Mal und Geteilt gemischt, nach Stufe.
- **Vietnamesisch (3 Wörter)** — drei fällige Wörter aus dem Kurs, vi →
  Deutsch als Auswahl. Ist der Kurs aus oder heute alles erledigt, steht der
  Weg grau als „Heute erledigt“ da; er verschwindet nicht.
- **5 E-Mails aufräumen** — nur sichtbar, wenn Google verbunden ist.

Jeder Weg lässt sich in den Einstellungen unter „Wege am Tor“ aus- und
wieder einschalten; mindestens einer bleibt immer an.

Die Positionen der Wege stehen fest. Ein Weg trägt den kleinen Zusatz
„Heute vorgeschlagen“: der Weg, der am längsten nicht gewählt wurde
(Gleichstand: Atmen, Mathe, Vietnamesisch, Mails). Es wird nichts gelernt und
nichts versteckt; nur die letzte Wahl je Weg wird gespeichert.

Darunter steht immer „Doch nicht“: die App wird verlassen.

### 4. Warum

Nach einem geschafften Weg kommt „Warum öffnest du …?“ mit Chips, eigenem
Grund und „Weiter“. Die Antwort geht ins Warum-Protokoll. Danach heißt der
Knopf „Weiter zur App“. Die Frage lässt sich in den Einstellungen abschalten.

### 5. Keine Minuten am Tor

Das Tor ist der Durchgang, keine Gutschrift. Minuten gibt es nur im
Bildschirm „Zeit zurückholen“: Vietnamesisch, Mathe-Runde, Mails, Training
und Borgen. Dazu kommt optional die **Aufgabe aus Notion erledigen**
(einstellbar unter „Daily Plan“):

- Sie zeigt die offenen Aufgaben aus dem zwischengespeicherten Daily Plan.
- Ein Tipp schreibt das Abhaken nach Notion. Minuten gibt es nur, wenn
  Notion die Änderung bestätigt (HTTP 2xx).
- Pro Aufgabe gibt es die Gutschrift (`planBonus`, Standard 3) nur einmal
  am Tag, höchstens `planMaxMinutes` (Standard 15) am Tag.
- Offline ist der Knopf grau und sagt kurz warum: „Offline – Notion-Aufgaben
  brauchen Internet.“
- Nur das Öffnen der Notion-App gibt keine Minuten mehr. Der alte Weg
  `openNotion()` ist entfernt; es gibt keine Gutschrift ohne bestätigten
  Schreibvorgang.

Mails und Notion-Aufgaben zahlen über die Regeln in `MailCredit` und
`PlanCredit` (geprüft in `MailCreditTest` und `PlanCreditTest`).

## Bildschirm aus

Der Bildschirm kann kurz ausgehen, weil die Statusleiste aufgeht oder das
Gerät neu zeichnet. Ein laufender Schritt bleibt dann stehen. Erst wenn das
Gerät länger als fünf Sekunden aus ist, wird das Overlay entfernt; der
Schritt beginnt beim nächsten Öffnen neu, ohne dass Minuten verloren gehen.

## Debug

`guardDebug` zeigt den Schritt als Zeile:
`Ablauf: Tor → Atmen → Warum → App · jetzt: Atmen`.
