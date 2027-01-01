# Gmail-Aufräumen einrichten

Diese Anleitung verbindet die App mit deinem Gmail-Konto. Ohne diese Schritte
bleibt die Karte „E-Mails aufräumen“ versteckt. Du brauchst etwa 15 Minuten und
ein Google-Konto.

Du legst **einen** OAuth-Client an: **Android**. Google erkennt die App am
Paketnamen und an der SHA-1 des Signaturschlüssels. Eine Client-ID in der App
oder im Build ist nicht nötig.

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

## 3. Android-Client

Öffne „APIs & Dienste“ → „Anmeldedaten“ → „Anmeldedaten erstellen“ →
„OAuth-Client-ID“ → „Android“.

- Name: zum Beispiel „SMK Android“
- Paketname: `app.socialmediakiller`
- SHA-1-Fingerabdruck: der SHA-1 des Signaturschlüssels
  `android/keystore/social-media-killer.p12`. Diesen Schlüssel benutzt der
  CI-Build (und auch ein lokaler Debug-Build), nicht den alten
  Debug-Schlüssel `~/.android/debug.keystore`.

Aktueller SHA-1: `C6:11:BC:EB:FC:F1:D3:52:FA:D7:B3:D0:84:C1:44:AD:E1:29:12:A6`

Ohne Rechner: Jeder Lauf des Workflows „Build Android APK“ schreibt den SHA-1
in die **Run summary** (Schritt „Check the signing key and print the SHA-1“).

Speichere den Android-Client. Die angezeigte Client-ID brauchst du nirgends
einzutragen.

## 4. In der App verbinden

1. Öffne „Einstellungen“ → „Konto & Geräte“ → „Google“.
2. Tippe auf „Google verbinden“, wähle dein Konto und erlaube den
   Gmail-Zugriff.
3. Tippe auf „Google-Verbindung prüfen“. Die Prüfung zeigt vier Schritte:
   Android-App bei Google, Konto gewählt, Zustimmung erteilt, Token erhalten
   und den Aufruf des Gmail-Profils (`GET users/me/profile`). Jeder Schritt
   hat ein grünes oder rotes Zeichen und einen kurzen Grund.
4. Erst wenn alles grün ist, erscheint „E-Mails aufräumen“ am Tor und unter
   „Zeit zurückholen“.

Typische Fehlermeldungen der Prüfung:

- „Google hat die Anmeldung abgebrochen“ direkt nach der Kontoauswahl –
  Google lehnt die App ab, ohne es genau zu sagen. Prüfe: Android-Client im
  selben Projekt wie Gmail API und Zustimmungsbildschirm, Paketname
  `app.socialmediakiller`, SHA-1 genau wie oben, deine Gmail-Adresse als
  Testnutzer, App auf „Testing“. Installiere die neueste APK.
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
