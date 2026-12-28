# Gmail-Aufräumen einrichten

Diese Anleitung verbindet die App mit deinem Gmail-Konto. Ohne diese Schritte
bleibt die Karte „E-Mails aufräumen“ versteckt. Du brauchst etwa 25 Minuten.

Du legst **zwei** OAuth-Clients an:

- **Webanwendung** – ihre Client-ID kommt in den Build
  (`VITE_GMAIL_WEB_CLIENT_ID`). Der Kontowähler der App zeigt auf diese ID.
- **Android** – Google prüft Paketname und SHA-1 des Signaturschlüssels.

## 1. Projekt und Gmail API

1. Öffne https://console.cloud.google.com und melde dich mit deinem
   Google-Konto an. Lege oben ein neues Projekt an, zum Beispiel
   „Social Media Killer“.
2. Öffne im Menü „APIs & Dienste“ → „Bibliothek“. Suche „Gmail API“ und
   tippe auf „Aktivieren“.

## 2. OAuth-Zustimmungsbildschirm

1. Öffne „APIs & Dienste“ → „OAuth-Zustimmungsbildschirm“.
2. Wähle „Extern“ und fülle Name, Support-E-Mail und Entwickler-E-Mail aus.
3. Bleibe auf „Testing“ (Testen). Eine Prüfung durch Google ist nicht nötig,
   solange nur du die App nutzt.
4. Trage unter „Testnutzer“ deine eigene Gmail-Adresse ein. Das Konto auf dem
   Handy muss dieselbe Adresse sein.
5. Öffne „Datenzugriff“ → „Bereiche hinzufügen“ und füge hinzu:
   `https://www.googleapis.com/auth/gmail.modify`
   Er erlaubt Lesen, Archivieren und Löschen in den Papierkorb.

## 3. Zwei OAuth-Clients

Öffne „APIs & Dienste“ → „Anmeldedaten“ → „Anmeldedaten erstellen“ →
„OAuth-Client-ID“.

**a) Webanwendung**

1. Anwendungstyp: „Webanwendung“. Name zum Beispiel „SMK Web“.
2. Keine Weiterleitungs-URL nötig.
3. Kopiere die Client-ID (endet auf `.apps.googleusercontent.com`). Das ist
   keine geheime ID; sie kommt in die Repository-Variable:

   **GitHub → Settings → Secrets and variables → Actions → Variables** →
   „New repository variable“:

   - Name: `VITE_GMAIL_WEB_CLIENT_ID`
   - Wert: die Web-Client-ID

**b) Android**

1. Anwendungstyp: „Android“. Name zum Beispiel „SMK Android“.
2. Paketname: `app.socialmediakiller`
3. SHA-1-Fingerabdruck: der SHA-1 des Signaturschlüssels
   `android/keystore/social-media-killer.p12`. Diesen Schlüssel benutzt der
   CI-Build (und auch ein lokaler Debug-Build), nicht den alten
   Debug-Schlüssel `~/.android/debug.keystore`.

   Auf deinem Rechner:

   ```bash
   PASS=$(sed -n 's/^storePassword=//p' android/keystore/keystore.properties | tr -d '\r')
   ALIAS=$(sed -n 's/^keyAlias=//p' android/keystore/keystore.properties | tr -d '\r')
   keytool -list -v -keystore android/keystore/social-media-killer.p12 -storetype PKCS12 \
     -storepass "$PASS" -alias "$ALIAS" | grep SHA1
   ```

   Ohne Rechner: Jeder Lauf des Workflows „Build Android APK“ schreibt den
   SHA-1 in die **Run summary** (Schritt „Check the signing key and print the
   SHA-1“). Dort kopieren.

4. Speichere den Android-Client. Eine Client-ID aus diesem Eintrag brauchst du
   nicht in die App zu schreiben.

## 4. Lokal bauen (optional)

Für einen eigenen Build ohne CI lege `.env.local` an (nicht committen):

```
VITE_GMAIL_WEB_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
```

Der alte Name `VITE_GMAIL_CLIENT_ID` wird noch gelesen, falls er schon
gesetzt ist. Der neue Name hat Vorrang.

## 5. In der App verbinden

1. Öffne „Einstellungen“ → „Konto & Geräte“ → „Google“.
2. Tippe auf „Google verbinden“, wähle dein Konto und erlaube den
   Gmail-Zugriff.
3. Tippe auf „Google-Verbindung prüfen“. Die Prüfung zeigt fünf Schritte:
   Web-Client-ID im Build, Konto gewählt, Zustimmung erteilt, Token erhalten
   und den Aufruf des Gmail-Profils (`GET users/me/profile`). Jeder Schritt
   hat ein grünes oder rotes Zeichen und einen kurzen Grund.
4. Erst wenn alles grün ist, erscheint „E-Mails aufräumen“ am Tor und unter
   „Zeit zurückholen“.

Typische Fehlermeldungen der Prüfung:

- `10: Developer error` – SHA-1 oder Paketname des Android-Clients passen
  nicht zur installierten APK.
- `12500` – Google-Anmeldung nicht möglich; Google-Konto und Play-Dienste
  prüfen.
- `403 access not configured` – Gmail API ist nicht aktiviert, die Adresse
  ist kein Testnutzer oder der Bereich `gmail.modify` fehlt.

Was die App dann macht:

- Am Tor: „5 E-Mails aufräumen“ (3–10 einstellbar). Eine Mail pro Karte mit
  Absender, Betreff, einer Vorschauzeile und dem Datum.
- Knöpfe: „Löschen“ (Papierkorb), „Archivieren“, „Behalten“.
  „Rückgängig“ gilt 5 Sekunden für die letzte Aktion.
- Unter „Zeit zurückholen“: dieselben Karten mit Gutschrift. 20 Sekunden pro
  Mail, als ganze Minuten (3 Mails = 1 Minute), höchstens 10 Minuten am Tag.
  Dieselbe Mail zahlt nur einmal.
- Filter: Posteingang, nur Werbung oder älter als 30 Tage.

Hinweise:

- Ohne Web-Client-ID passiert nichts: Die Karte wird nicht angezeigt, es gibt
  keine Anfrage an Google. Der Workflow baut trotzdem weiter, außer du
  startest ihn mit `requireGmail` (oder setzt die Repository-Variable
  `REQUIRE_GMAIL=true`).
- Im Testmodus läuft das Zugriffstoken nach 7 Tagen ab. Dann meldest du dich
  in den Einstellungen neu an. Das ist normal und kein Fehler.
- „Löschen“ verschiebt eine Mail in den Papierkorb. Endgültig löschen kann
  die App nicht. 30 Tage lang ist die Mail wiederherstellbar.
- Der Abmelden-Knopf in den Einstellungen löscht das Token vom Gerät und
  meldet es bei Google ab.
- Das Token liegt verschlüsselt in einem Speicher, dessen Schlüssel im
  Android-Keystore bleibt. Es wird nie geloggt und nie ins Repo geschrieben.
- Fehler (offline, 401, 429) erscheinen als kurze Meldung. Bei 429 fragt die
  App genau einmal erneut. Ist keine Mail da, sagt sie „Nichts zu tun“ und
  bietet die anderen Wege an.
