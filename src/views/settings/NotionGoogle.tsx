import { useEffect, useState } from "react";
import { Range } from "../../components/Range";
import { clearPlanCache, openPlanItems, readPlanCache, refreshDailyPlan } from "../../lib/dailyPlan";
import {
  gmailConfigured,
  gmailDiagnose,
  gmailError,
  gmailSignIn,
  gmailSignOut,
  gmailStatus,
  guardDebug,
  isNativeApp,
  syncPlanToGuard,
  type GmailDiagnosis,
  type GmailStatus,
} from "../../lib/guard";
import {
  NOTION_DB_ID,
  clearNotionToken,
  listNotionDatabases,
  markNotionAuto,
  notionConfigured,
  notionToken,
  saveNotionToken,
  syncNotion,
  testNotionConnection,
} from "../../lib/notion";
import { dayKey, useApp } from "../../lib/store";
import { Block, Row, Toggle, useSettingsCtx } from "./parts";

/** Gmail is left out for now: the Google card and its mail controls stay hidden. */
const SHOW_GOOGLE_CARD = false;

/** Notion sync, the daily plan and (hidden) the Google connection. */
export function NotionGoogleSection() {
  const state = useApp();
  const { settings } = state;
  const { change, protect } = useSettingsCtx();
  const native = isNativeApp();

  const [notionValue, setNotionValue] = useState(() => notionToken());
  const [notionSaved, setNotionSaved] = useState(() => notionConfigured());
  const [notionBusy, setNotionBusy] = useState(false);
  const [notionNote, setNotionNote] = useState("");
  const [notionList, setNotionList] = useState<{ id: string; title: string }[] | null>(null);
  const [planSource, setPlanSource] = useState(() => settings.notionPlan);
  const [planDone, setPlanDone] = useState(() => settings.notionPlanDoneProp);
  const [planDate, setPlanDate] = useState(() => settings.notionPlanDateProp);
  const [planBusy, setPlanBusy] = useState(false);
  const [planNote, setPlanNote] = useState("");
  const [guardPlan, setGuardPlan] = useState("");

  // Hidden Google card state. Kept exactly as it was; only shown when
  // SHOW_GOOGLE_CARD is true.
  const [google, setGoogle] = useState<GmailStatus | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleNote, setGoogleNote] = useState("");
  const [googleDiag, setGoogleDiag] = useState<GmailDiagnosis | null>(null);
  const [googleDiagBusy, setGoogleDiagBusy] = useState(false);

  const saveNotion = () => {
    const clean = saveNotionToken(notionValue);
    setNotionValue(clean);
    setNotionSaved(clean.length > 0);
    setNotionNote(clean ? "Token gespeichert." : "Token gelöscht.");
  };

  const testNotion = () => {
    if (!notionValue.trim()) return;
    setNotionBusy(true);
    setNotionNote("Notion wird gefragt …");
    void testNotionConnection(notionValue)
      .then((result) => {
        setNotionNote(result.ok ? `Verbunden mit „${result.title || "Datenbank"}“.` : result.error ?? "Keine Verbindung.");
      })
      .finally(() => setNotionBusy(false));
  };

  const showNotionDatabases = () => {
    if (!notionValue.trim()) return;
    setNotionBusy(true);
    setNotionNote("Notion wird gefragt …");
    void listNotionDatabases(notionValue)
      .then((result) => {
        if (!result.ok) {
          setNotionList(null);
          setNotionNote(result.error ?? "Keine Verbindung.");
          return;
        }
        const list = result.databases ?? [];
        setNotionList(list);
        setNotionNote(
          list.length === 0
            ? "Der Token sieht keine Datenbank. Teile die Datenbank in Notion mit der Integration."
            : `${list.length} ${list.length === 1 ? "Datenbank" : "Datenbanken"} gefunden.`,
        );
      })
      .finally(() => setNotionBusy(false));
  };

  const syncNotionNow = () => {
    setNotionBusy(true);
    setNotionNote("Synchronisiere …");
    void syncNotion(state)
      .then((result) => {
        if (result.ok) markNotionAuto(dayKey());
        setNotionNote(result.ok ? result.message ?? "Synchronisiert." : result.error ?? "Sync fehlgeschlagen.");
      })
      .finally(() => setNotionBusy(false));
  };

  const removeNotion = () => {
    clearNotionToken();
    setNotionValue("");
    setNotionSaved(false);
    setNotionNote("Token gelöscht.");
  };

  const savePlan = () => {
    const nextSource = planSource.trim();
    const nextDone = planDone.trim() === "Erledigt" ? "" : planDone.trim();
    const nextDate = planDate.trim();
    setPlanDone(nextDone);
    change({ notionPlan: nextSource, notionPlanDoneProp: nextDone, notionPlanDateProp: nextDate });
    if (!nextSource) {
      clearPlanCache();
      setPlanNote("Daily Plan entfernt.");
      return;
    }
    setPlanBusy(true);
    setPlanNote("Daily Plan wird geladen …");
    void refreshDailyPlan({ source: nextSource, doneProp: nextDone, dateProp: nextDate, force: true })
      .then((result) => {
        if (result.ok) {
          const all = result.cache?.items ?? [];
          const open = openPlanItems(all).length;
          const kind = result.cache?.mode === "database" ? "Datenbank" : "Seite";
          const diag = result.cache?.diag ? ` ${result.cache.diag}` : "";
          setPlanNote(`${open} offene Aufgaben geladen (${all.length} Einträge, gelesen als ${kind}).${diag}`);
          // The guard list for "Zeit zurückholen" must follow right away.
          void syncPlanToGuard(settings).then(readGuardPlan);
        } else {
          setPlanNote(result.error ?? "Keine Verbindung.");
        }
      })
      .finally(() => setPlanBusy(false));
  };

  const dropPlanCache = () => {
    clearPlanCache();
    setPlanNote("Lokaler Plan-Cache gelöscht.");
  };

  // What the background guard holds for "Zeit zurückholen" (diagnosis line).
  const readGuardPlan = () => {
    void guardDebug().then((dbg) => {
      if (!dbg) return;
      setGuardPlan(
        `${dbg.planTasks} Aufgaben, Token ${dbg.planHasToken ? "da" : "fehlt"}, Dienst ${dbg.running ? "läuft" : "aus"}`,
      );
    });
  };

  useEffect(() => {
    readGuardPlan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runGoogleDiagnose = () => {
    setGoogleDiagBusy(true);
    void gmailDiagnose()
      .then((result) => setGoogleDiag(result))
      .finally(() => setGoogleDiagBusy(false));
  };

  useEffect(() => {
    if (!SHOW_GOOGLE_CARD) return;
    let alive = true;
    const refresh = () => {
      void gmailStatus().then((next) => {
        if (alive) setGoogle(next);
      });
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  return (
    <>
      <Block ids={["notionToken"]} label="Notion-Sync">
        <Row id="notionToken">
          <p className="tiny">
            Ein Eintrag pro Tag in deiner Notion-Datenbank. Die App legt fehlende Spalten an und aktualisiert den
            Eintrag des Tages, statt einen zweiten anzulegen. Datenbank-ID: {NOTION_DB_ID}
          </p>
          <input
            className="reason-input notion-token"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={notionValue}
            placeholder="Notion-Token einfügen"
            aria-label="Notion-Token"
            onChange={(event) => setNotionValue(event.target.value)}
          />
          <div className="row-gap">
            <button className="btn primary" disabled={notionBusy} onClick={saveNotion}>
              Token speichern
            </button>
            <button className="btn" disabled={!notionValue.trim() || notionBusy} onClick={testNotion}>
              {notionBusy ? "Notion wird gefragt …" : "Verbindung testen"}
            </button>
            <button className="btn" disabled={!notionSaved || notionBusy} onClick={syncNotionNow}>
              Jetzt synchronisieren
            </button>
            <button className="btn ghost" disabled={!notionSaved || notionBusy} onClick={removeNotion}>
              Token löschen
            </button>
          </div>
          {notionNote && <p className="tiny">{notionNote}</p>}
          <div className="row-gap">
            <button className="btn ghost" disabled={!notionValue.trim() || notionBusy} onClick={showNotionDatabases}>
              Datenbanken anzeigen
            </button>
          </div>
          {notionList && notionList.length > 0 && (
            <div>
              <p className="tiny">Diese Datenbanken sieht der Token (Diagnose, nur zum Nachschauen):</p>
              {notionList.map((db) => (
                <p className="tiny" key={db.id}>
                  <strong>{db.title}</strong> — {db.id}
                </p>
              ))}
            </div>
          )}
          <p className="tiny">
            Der Token bleibt nur auf diesem Gerät und wird nie in eine Sicherung geschrieben. Die App synchronisiert
            einmal pro Tag automatisch den heutigen Eintrag.
          </p>
        </Row>
      </Block>

      <Block ids={["notionColumns"]} label="Spalten">
        <Row id="notionColumns">
          <p className="note">
            Die App schreibt in die vorhandenen Spalten: Tag, Datum, Social-Media-Zeit (Min), Limit (Min), Unter Limit,
            Verdient (Min), Geborgt (Min), Schulden (Min), Liegestütze, Kniebeugen, Klimmzüge, Geöffnet, Doch nicht,
            Party (Min), Späteste Uhrzeit, Serie (Tage) und Notiz.
          </p>
          <p className="tiny">
            Neue Spalten legt die App nur an, wenn „Manuell (Min)“ oder „Vietnamesisch richtig“ fehlen. Andere Spalten
            wie „Genutzt“ werden nie doppelt angelegt. „Notiz“ hält den letzten „Warum?“-Grund des Tages. Die
            Einrichtung steht in docs/notion-sync.md.
          </p>
        </Row>
      </Block>

      <Block
        ids={[
          "notionPlan",
          "notionPlanDoneProp",
          "notionPlanDateProp",
          "planWay",
          "planBonus",
          "planMaxMinutes",
          "planTaskMinutes",
        ]}
        label="Daily Plan"
      >
        <Row id="notionPlan">
          <p className="tiny">
            Link zu einer Notion-Seite oder Aufgaben-Datenbank einfügen. Die App liest sie mit demselben Token, zeigt die
            offenen Punkte auf dem Startbildschirm unter „Heute“ und kann sie hier abhaken.
          </p>
          <input
            className="reason-input"
            type="url"
            autoComplete="off"
            spellCheck={false}
            value={planSource}
            placeholder="Notion-Link oder 32-stellige ID"
            aria-label="Daily Plan Link oder ID"
            onChange={(event) => setPlanSource(event.target.value)}
          />
          <div className="row-gap">
            <button className="btn primary" disabled={planBusy} onClick={savePlan}>
              {planBusy ? "Plan wird geladen …" : "Plan speichern & laden"}
            </button>
            <button className="btn ghost" onClick={dropPlanCache}>
              Plan-Cache leeren
            </button>
          </div>
          {planNote && <p className="tiny">{planNote}</p>}
          <p className="tiny">
            Der Plan-Link wird in der Sicherung gespeichert, der Notion-Token nie. Zwischengespeichert:{" "}
            {(() => {
              const cache = readPlanCache();
              if (!cache) return "noch nichts";
              return `${cache.items.length} Punkte, Stand ${new Date(cache.fetchedAt).toLocaleString()}`;
            })()}
          </p>
          {(() => {
            const diag = readPlanCache()?.diag;
            return diag ? <p className="tiny">Gelesen: {diag}</p> : null;
          })()}
          {guardPlan && <p className="tiny">Hintergrund-Dienst: {guardPlan}</p>}
        </Row>

        <Row id="notionPlanDoneProp">
          <input
            className="reason-input"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={planDone}
            placeholder="Erledigt-Spalte, z. B. Erledigt"
            aria-label="Erledigt-Spalte"
            onChange={(event) => setPlanDone(event.target.value)}
          />
        </Row>
        <Row id="notionPlanDateProp">
          <input
            className="reason-input"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={planDate}
            placeholder="Datum-Spalte, z. B. Datum (leer = automatisch)"
            aria-label="Datum-Spalte"
            onChange={(event) => setPlanDate(event.target.value)}
          />
        </Row>

        <Row id="planWay">
          <Toggle label="" checked={settings.planWay} onChange={(planWay) => change({ planWay })} />
        </Row>
        <Row id="planBonus">
          <Range
            label=""
            value={settings.planBonus}
            min={0}
            max={10}
            step={1}
            suffix="Min"
            onChange={(planBonus) => change({ planBonus })}
          />
        </Row>
        <Row id="planMaxMinutes">
          <Range
            label=""
            value={settings.planMaxMinutes}
            min={0}
            max={60}
            step={1}
            suffix="Min"
            onChange={(planMaxMinutes) => change({ planMaxMinutes })}
          />
        </Row>

        <Row id="planTaskMinutes">
          {(() => {
            const openTasks = openPlanItems(readPlanCache()?.items ?? []);
            if (openTasks.length === 0) {
              return <p className="tiny">Noch keine offenen Aufgaben geladen. Nach dem Laden stehen sie hier.</p>;
            }
            return (
              <>
                <span className="label">Zeit pro Aufgabe</span>
                <p className="tiny">
                  Jede Aufgabe kann ihre eigene Zeit geben. Ohne eigene Einstellung gilt „Minuten pro bestätigter
                  Aufgabe“ oben.
                </p>
                <div className="plan-min-list">
                  {openTasks.slice(0, 20).map((item) => {
                    const own = settings.planTaskMinutes?.[item.id];
                    const value = own ?? settings.planBonus;
                    const set = (next: number) =>
                      change({
                        planTaskMinutes: {
                          ...(settings.planTaskMinutes ?? {}),
                          [item.id]: Math.max(0, Math.min(30, next)),
                        },
                      });
                    return (
                      <div className="plan-min-row" key={item.id}>
                        <span className="plan-min-name">{item.text}</span>
                        <span className="plan-min-step">
                          <button
                            className="plan-min-btn"
                            aria-label="Eine Minute weniger"
                            disabled={value <= 0}
                            onClick={() => set(value - 1)}
                          >
                            −
                          </button>
                          <b>{value} Min</b>
                          <button
                            className="plan-min-btn"
                            aria-label="Eine Minute mehr"
                            disabled={value >= 30}
                            onClick={() => set(value + 1)}
                          >
                            +
                          </button>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}
          <p className="tiny">
            Jede Aufgabe zahlt nur einmal am Tag. Gutschrift gibt es nur, wenn Notion das Abhaken bestätigt. Offline ist
            der Knopf grau mit kurzem Grund.
          </p>
        </Row>
      </Block>

      {SHOW_GOOGLE_CARD && (
        <Block ids={["googleAccount"]} label="Google">
          <Row id="googleAccount">
            {!gmailConfigured() ? (
              <>
                <p className="note">Dieses Build hat keine Web-Client-ID. „E-Mails aufräumen“ erscheint nicht.</p>
                <p className="tiny">
                  Die Anmeldung braucht ein Google-Cloud-Projekt mit zwei OAuth-Clients (Webanwendung und Android). Die
                  Web-Client-ID steht in der Repository-Variable VITE_GMAIL_WEB_CLIENT_ID. Die Anleitung steht in
                  docs/gmail-setup.md.
                </p>
              </>
            ) : google?.connected ? (
              <>
                <p className="note">Verbunden mit {google.email}.</p>
                <p className="tiny">Am Tor und unter „Zeit zurückholen“ erscheint jetzt die Mail-Option.</p>
                <button
                  className="btn ghost"
                  disabled={googleBusy}
                  onClick={() =>
                    protect(() => {
                      setGoogleBusy(true);
                      setGoogleNote("");
                      void gmailSignOut()
                        .then((next) => setGoogle(next))
                        .finally(() => setGoogleBusy(false));
                    }, "Google trennen")
                  }
                >
                  Google trennen
                </button>
              </>
            ) : (
              <>
                <p className="note">Noch nicht verbunden. Ohne Verbindung bleibt die Mail-Option verborgen.</p>
                <button
                  className="btn primary"
                  disabled={googleBusy || !native}
                  onClick={() => {
                    setGoogleBusy(true);
                    setGoogleNote("");
                    void gmailSignIn()
                      .then((next) => {
                        if (next) setGoogle(next);
                      })
                      .catch((error) => setGoogleNote(gmailError(error)))
                      .finally(() => setGoogleBusy(false));
                  }}
                >
                  {googleBusy ? "Google wird gefragt …" : "Google verbinden"}
                </button>
                {!native && <p className="tiny">Die Anmeldung geht nur in der Android-App.</p>}
              </>
            )}
            {googleNote && <p className="tiny neg">{googleNote}</p>}
            {native && (
              <>
                <button className="btn" disabled={googleDiagBusy} onClick={runGoogleDiagnose}>
                  {googleDiagBusy ? "Google wird geprüft …" : "Google-Verbindung prüfen"}
                </button>
                {googleDiag && (
                  <ul className="diag-list">
                    {googleDiag.steps.length === 0 && <li className="diag-bad">❌ Keine Antwort von der Google-Prüfung.</li>}
                    {googleDiag.steps.map((step) => (
                      <li key={step.key} className={step.ok ? "diag-ok" : "diag-bad"}>
                        <b>
                          {step.ok ? "✅" : "❌"} {step.label}
                        </b>
                        <span className="tiny"> {step.detail}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            <Range
              label="Mails pro Weg"
              value={settings.mailCount}
              min={3}
              max={10}
              step={1}
              suffix="Mails"
              onChange={(mailCount) => change({ mailCount })}
            />
            <div className="chips">
              {(
                [
                  { id: "inbox", label: "Posteingang" },
                  { id: "promotions", label: "Nur Werbung" },
                  { id: "old30", label: "Älter als 30 Tage" },
                ] as const
              ).map((choice) => (
                <button
                  key={choice.id}
                  className={`chip ${settings.mailFilter === choice.id ? "active" : ""}`}
                  onClick={() => change({ mailFilter: choice.id })}
                >
                  {choice.label}
                </button>
              ))}
            </div>
            <p className="tiny">
              Eine bearbeitete Mail gibt 20 Sekunden, als ganze Minuten. Höchstens 10 Minuten am Tag. Löschen verschiebt
              nur in den Papierkorb.
            </p>
          </Row>
        </Block>
      )}
    </>
  );
}
