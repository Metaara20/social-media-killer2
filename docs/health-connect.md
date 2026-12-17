# Health Connect: Übungen von anderen Apps lesen

Nur eine Recherche-Notiz. Der Code ist **nicht** gebaut. Wir entscheiden
später, ob wir das brauchen.

## Idee

Viele Trainings-Apps (z. B. FitNotes, Hevy, Samsung Health) schreiben ihre
Einheiten nach Health Connect. Liest unsere App dort, könnte ein
Krafttraining von selbst im manuellen Zähler landen – ohne Abtippen. Das
braucht die Zustimmung der Person und hängt davon ab, ob die andere App
wirklich schreibt.

## Was Health Connect braucht

- Bibliothek: `androidx.health.connect:connect-client` (Health Connect ist
  ab Android 14 im System; auf Android 9–13 braucht es die Health-Connect-App
  aus dem Play Store).
- Eintrag im Manifest: `android.permission.health.READ_EXERCISE`.
  Für mehr Daten zusätzlich z. B. `android.permission.health.READ_STEPS`,
  `READ_DISTANCE`, `READ_TOTAL_CALORIES_BURNED`.
- Abfrage der Berechtigung über den Vertrag
  `PermissionController.createRequestPermissionResultContract()` in einem
  `ActivityResultLauncher`; vorher prüfen, ob Health Connect verfügbar ist
  (`HealthConnectClient.getSdkStatus(context)`).
- Lesen über `HealthConnectClient.getOrCreate(context)` und
  `client.readRecords(ReadRecordsRequest(...))` mit Zeitraum und
  Seitengröße.

## Datentypen

| Datentyp | Was drin steht | Nutzen für uns |
|----------|----------------|----------------|
| `ExerciseSessionRecord` | Übungsart (`ExerciseType.STRENGTH_TRAINING` …), Start, Ende, Titel, Notizen, Herkunft | Session und Dauer; daraus Minuten oder geschätzte Wiederholungen |
| `StepsRecord` | Schritte in einem Zeitraum | nicht nötig |
| `TotalCaloriesBurnedRecord` | Kalorien | nicht nötig |
| `DistanceRecord` | Strecke | nicht nötig |
| `WeightRecord` / `BodyFatRecord` | Körperdaten | nein, gehört nicht hierher |

Jeder Datensatz hat `metadata.dataOrigin.packageName`. Damit erkennen wir,
welche App geschrieben hat, und können nur bekannte Quellen übernehmen.

## Offene Fragen vor einer Umsetzung

1. Schreibt die Trainings-App überhaupt nach Health Connect? Das lässt sich
   in der Health-Connect-App unter „Daten und Zugriff“ prüfen.
2. Gibt es Wiederholungen? `ExerciseSessionRecord` kennt keine Sätze oder
   Wiederholungen, nur Art, Dauer und Notizen. Wiederholungen müssten wir aus
   Dauer und Übungsart schätzen oder aus dem Titel lesen. Genauigkeit wäre
   geraten – der manuelle Zähler mit eigenen Presets bleibt die ehrlichere
   Quelle.
3. Dubletten: Ein Import muss über die Health-Connect-Record-ID doppelt
   gezählte Einträge verhindern und den Tagesdeckel (Standard 30 Min) sowie
   das Rückgängig-Fenster einhalten.
4. Datenschutz: Gelesene Daten bleiben auf dem Gerät, wie beim manuellen
   Zähler. Die Berechtigung kann jederzeit in Health Connect widerrufen
   werden.

## Empfehlung

Zuerst prüfen, ob die andere App schreibt (Frage 1). Nur dann lohnt ein
kleiner Import für `ExerciseSessionRecord` mit Minuten-Gutschrift über
denselben Pfad wie der manuelle Zähler. Wiederholungen aus Health Connect
würden wir nicht raten.
