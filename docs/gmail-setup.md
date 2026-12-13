# Gmail-Aufräumen einrichten

Diese Anleitung verbindet die App mit deinem Gmail-Konto. Ohne diese Schritte
bleibt die Karte „E-Mails aufräumen" versteckt. Du brauchst etwa 20 Minuten.

1. Öffne https://console.cloud.google.com und melde dich mit deinem
   Google-Konto an. Lege oben ein neues Projekt an, zum Beispiel
   „Social Media Killer".

2. Öffne im Menü „APIs & Dienste" → „Bibliothek". Suche „Gmail API" und
   tippe auf „Aktivieren".

3. Öffne „APIs & Dienste" → „OAuth-Zustimmungsbildschirm". Wähle
   „Extern" und fülle Name, Support-E-Mail und Entwickler-E-Mail aus.

4. Bleibe im Zustimmungsbildschirm auf „Testen" (Testing). Trage unter
   „Testnutzer" deine eigene Gmail-Adresse ein. Eine Prüfung durch Google
   ist nicht nötig, solange nur du die App nutzt.

5. Öffne „Datenzugriff" → „Bereiche hinzufügen". Füge diesen Bereich ein:
   `https://www.googleapis.com/auth/gmail.modify`
   Er erlaubt Lesen, Archivieren und Löschen in den Papierkorb.

6. Öffne „APIs & Dienste" → „Anmeldedaten" → „Anmeldedaten erstellen" →
   „OAuth-Client-ID". Wähle als Anwendungstyp „Android".

7. Trage den Paketnamen der App ein: `app.socialmediakiller`

8. Trage den SHA-1-Fingerabdruck deines Debug-Schlüssels ein. Du findest ihn
   im Terminal mit:
   `keytool -list -v -keystore "%USERPROFILE%\.android\debug.keystore" -alias androiddebugkey -storepass android -keypass android`
   Kopiere die Zeile „SHA1:". Für eine echte APK brauchst du später den
   SHA-1 des Release-Schlüssels, sonst schlägt die Anmeldung fehl.

9. Kopiere die erzeugte Client-ID. Lege sie lokal in eine Datei, die nicht
   im Repo liegt, zum Beispiel `.env.local`:
   `VITE_GMAIL_CLIENT_ID=1234567890-abc.apps.googleusercontent.com`
   Committe diese Datei nie. Die App liest nur diesen Wert.

10. Baue die App neu und starte sie. Öffne „Einstellungen" → „Konto &
    Geräte" und tippe auf „Google verbinden". Google zeigt den Kontowähler
    (Credential Manager) und danach einmal die Zustimmung für Gmail. Erst
    danach erscheint „E-Mails aufräumen".

Was die App dann macht:

- Am Tor: „5 E-Mails aufräumen" (3–10 einstellbar). Eine Mail pro Karte mit
  Absender, Betreff, einer Vorschauzeile und dem Datum.
- Knöpfe: „Löschen" (Papierkorb), „Archivieren", „Behalten".
  „Rückgängig" gilt 5 Sekunden für die letzte Aktion.
- Unter „Zeit zurückholen": dieselben Karten mit Gutschrift. 20 Sekunden pro
  Mail, als ganze Minuten (3 Mails = 1 Minute), höchstens 10 Minuten am Tag.
  Dieselbe Mail zahlt nur einmal.
- Filter: Posteingang, nur Werbung oder älter als 30 Tage.

Hinweise:

- Ohne Client-ID passiert nichts: Die Karte wird nicht angezeigt, es gibt
  keine Anfrage an Google.
- Im Testmodus läuft das Zugriffstoken nach 7 Tagen ab. Dann meldest du dich
  in den Einstellungen neu an. Das ist normal und kein Fehler.
- „Löschen" verschiebt eine Mail in den Papierkorb. Endgültig löschen kann
  die App nicht. 30 Tage lang ist die Mail wiederherstellbar.
- Der Abmelden-Knopf in den Einstellungen löscht das Token vom Gerät und
  meldet es bei Google ab.
- Das Token liegt verschlüsselt in einem Speicher, dessen Schlüssel im
  Android-Keystore bleibt. Es wird nie geloggt und nie ins Repo geschrieben.
- Fehler (offline, 401, 429) erscheinen als kurze Meldung. Bei 429 fragt die
  App genau einmal erneut. Ist keine Mail da, sagt sie „Nichts zu tun" und
  bietet die anderen Wege an.
