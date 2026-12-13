import { useEffect, useMemo, useState } from "react";
import { QuizCard } from "../components/QuizCard";
import { DangerAction } from "../components/Safety";
import { Range } from "../components/Range";
import { VI_ITEMS } from "../data/vi";
import {
  buildDayPlan,
  learnStreak,
  learnStreakLabel,
  makeQuiz,
  quizKindFor,
  type QuizQuestion,
} from "../lib/learn";
import {
  dayKey,
  learnAnswer,
  noteLearnDay,
  resetLearnProgress,
  updateSettings,
  useApp,
} from "../lib/store";
import { hasVietnameseVoice, isNativePlatform, speechAvailable } from "../lib/learnVoice";
import {
  askLearnPermission,
  learnPermission,
  notificationsSupported,
  scheduleLearnReminder,
} from "../lib/learnNotify";
import { tapFeedback } from "../lib/haptics";

const VI_BY_ID = new Map(VI_ITEMS.map((item) => [item.id, item]));

const PERMISSION_TEXT: Record<string, string> = {
  granted: "Erinnerungen sind erlaubt.",
  denied: "Benachrichtigungen sind für die App aus. Android-Einstellungen → Apps → Social Media Killer → Benachrichtigungen.",
  prompt: "Für die tägliche Erinnerung braucht Android deine Erlaubnis.",
  unknown: "Erinnerungen lassen sich hier nicht prüfen – sie gehören zur Android-App.",
};

function HourSelect({ value, onChange }: { value: number; onChange: (hour: number) => void }) {
  return (
    <label className="hour-row">
      <span>Erinnerung um</span>
      <select className="hour-select" value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {Array.from({ length: 24 }, (_, hour) => (
          <option key={hour} value={hour}>
            {`${hour}`.padStart(2, "0")}:00
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * The Vietnamese course: a five-minute plan, audio, optional repetition and a
 * quiet series. It never touches the screen-time account — only the existing
 * lock-screen alternative can credit minutes, through the same altBonus.
 */
export function LearnView({ onBack, onOpenSettings }: { onBack: () => void; onOpenSettings: () => void }) {
  const state = useApp();
  const { settings } = state;
  const today = dayKey();
  const plan = useMemo(
    () => buildDayPlan(VI_ITEMS, state.learn.items, today, settings.learnNewPerDay),
    [state.learn.items, today, settings.learnNewPerDay],
  );
  const streak = learnStreak(state.learn.days, today);
  const best = Math.max(state.learn.best, streak);
  const doneToday = state.learn.days[today]?.done === true;
  const dayRecord = state.learn.days[today];

  const [session, setSession] = useState<{
    questions: QuizQuestion[];
    /** Practice rounds keep the box they have; see answer(). */
    practice: boolean[];
    index: number;
    correct: number;
    fresh: number;
    total: number;
  } | null>(null);
  const [summary, setSummary] = useState<{ correct: number; total: number } | null>(null);
  const [voiceOk, setVoiceOk] = useState<boolean | null>(null);
  const [permission, setPermission] = useState("unknown");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let alive = true;
    void hasVietnameseVoice().then((ok) => {
      if (alive) setVoiceOk(ok);
    });
    void learnPermission().then((next) => {
      if (alive) setPermission(next);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Keep exactly one reminder. A finished day moves it to tomorrow.
  useEffect(() => {
    if (!settings.learnEnabled) return;
    void scheduleLearnReminder({
      hour: settings.learnReminderHour,
      doneToday,
      newCount: Math.max(1, plan.fresh.length),
      reviewCount: plan.reviews.length + plan.practice.length,
    });
    // Deliberately not on every answer: one reminder per start and per finished day.
  }, [settings.learnEnabled, settings.learnReminderHour, doneToday]);

  const start = async () => {
    if (plan.total === 0) {
      setNotice("Heute ist nichts fällig. Morgen geht es weiter.");
      return;
    }
    const tasks = [
      ...plan.reviews.map((id) => ({ id, practice: false })),
      ...plan.fresh.map((id) => ({ id, practice: false })),
      ...plan.practice.map((id) => ({ id, practice: true })),
    ];
    const speechReady = await speechAvailable();
    const questions: QuizQuestion[] = [];
    const practice: boolean[] = [];
    tasks.forEach((task, index) => {
      const item = VI_BY_ID.get(task.id);
      if (!item) return;
      questions.push(makeQuiz(item, VI_ITEMS, quizKindFor(index, speechReady)));
      practice.push(task.practice);
    });
    tapFeedback(10);
    setSummary(null);
    setNotice("");
    setSession({ questions, practice, index: 0, correct: 0, fresh: plan.fresh.length, total: questions.length });
  };

  const answer = (correct: boolean | null) => {
    if (!session || correct === null) return;
    const question = session.questions[session.index];
    if (!question) return;
    // A practice round must not push a word further out, but a wrong answer
    // still means: come back tomorrow.
    if (!session.practice[session.index] || !correct) learnAnswer(question.itemId, correct, today);
    setSession({ ...session, correct: session.correct + (correct ? 1 : 0) });
  };

  const next = () => {
    if (!session) return;
    if (session.index + 1 < session.questions.length) {
      setSession({ ...session, index: session.index + 1 });
      return;
    }
    noteLearnDay(today, { fresh: session.fresh, total: session.total });
    setSummary({ correct: session.correct, total: session.total });
    setSession(null);
  };

  const current = session ? session.questions[session.index] : null;
  const currentItem = current ? VI_BY_ID.get(current.itemId) : undefined;

  return (
    <div className="view learn-view">
      <button className="back-btn" onClick={onBack}>
        ← Zurück
      </button>
      <header className="page-head">
        <h1 className="page-title">Vietnamesisch</h1>
        <p className="page-sub">A2 für den Alltag · Nord (Hanoi) · ca. 5 Minuten am Tag</p>
      </header>

      {!settings.learnEnabled ? (
        <section className="card">
          <span className="label">Kurs ist aus</span>
          <p className="note">
            Der Lernbereich ist abgeschaltet. Dein Fortschritt bleibt erhalten, und am Konto ändert sich nichts.
          </p>
          <button className="btn primary" onClick={() => updateSettings({ learnEnabled: true })}>
            Kurs einschalten
          </button>
          <button className="btn ghost" onClick={onOpenSettings}>
            Zu den Einstellungen
          </button>
        </section>
      ) : current && currentItem ? (
        <>
          <div className="learn-progress" aria-hidden="true">
            <span style={{ width: `${((session?.index ?? 0) / Math.max(1, session?.total ?? 1)) * 100}%` }} />
          </div>
          <QuizCard
            key={`${current.itemId}-${session?.index ?? 0}`}
            question={current}
            item={currentItem}
            rate={settings.learnTtsRate}
            index={session?.index ?? 0}
            total={session?.total ?? 0}
            onAnswer={answer}
            onNext={next}
          />
        </>
      ) : summary ? (
        <section className="card learn-summary">
          <span className="label">Fertig für heute</span>
          <p className="learn-big">
            {summary.correct} / {summary.total}
          </p>
          <p className="note">richtig beantwortet. Falsche Wörter kommen morgen wieder.</p>
          <p className="tiny">{learnStreakLabel(streak)} · beste Serie {best}</p>
          <button className="btn primary" onClick={() => setSummary(null)}>
            Zurück zum Überblick
          </button>
          <button className="btn ghost" onClick={onBack}>
            Zur Startseite
          </button>
        </section>
      ) : (
        <>
          <section className="card learn-today">
            <div className="row-between">
              <span className="label">Heute</span>
              <span className="label dim">{learnStreakLabel(streak)}</span>
            </div>
            <div className="learn-counts">
              <div>
                <b>{plan.fresh.length}</b>
                <span>neue Wörter</span>
              </div>
              <div>
                <b>{plan.reviews.length + plan.practice.length}</b>
                <span>Wiederholungen</span>
              </div>
              <div>
                <b>{Math.max(1, Math.round(plan.total * 0.35))}</b>
                <span>Minuten</span>
              </div>
            </div>
            <p className="note">
              {doneToday
                ? "Für heute ist das Pensum geschafft. Etwas mehr geht immer, muss aber nicht."
                : plan.total > 0
                  ? "Ein kurzer Durchgang: fällige Wörter, ein paar neue, dann eine letzte Runde."
                  : "Heute ist nichts fällig. Morgen kommen die nächsten Wiederholungen."}
            </p>
            <button className="btn primary" onClick={() => void start()} disabled={plan.total === 0}>
              {doneToday ? "Noch eine Runde" : "Jetzt lernen"}
            </button>
            {(dayRecord?.correct ?? 0) + (dayRecord?.wrong ?? 0) > 0 && (
              <p className="tiny">
                Heute schon {dayRecord?.correct ?? 0} richtig, {dayRecord?.wrong ?? 0} falsch. Beste Serie: {best}.
              </p>
            )}
            {notice && <p className="tiny">{notice}</p>}
          </section>

          <section className="card">
            <div className="row-between">
              <span className="label">Tägliche Erinnerung</span>
              <span className="label dim">{notificationsSupported() ? "Android" : "nur App"}</span>
            </div>
            {notificationsSupported() ? (
              <>
                <HourSelect
                  value={settings.learnReminderHour}
                  onChange={(learnReminderHour) => updateSettings({ learnReminderHour })}
                />
                <p className="note">{PERMISSION_TEXT[permission] ?? PERMISSION_TEXT.unknown}</p>
                {permission !== "granted" && permission !== "unknown" && (
                  <button
                    className="btn"
                    onClick={() =>
                      void askLearnPermission().then((next) => {
                        setPermission(next);
                        if (next === "granted") {
                          void scheduleLearnReminder({
                            hour: settings.learnReminderHour,
                            doneToday,
                            newCount: Math.max(1, plan.fresh.length),
                            reviewCount: plan.reviews.length + plan.practice.length,
                          });
                        }
                      })
                    }
                  >
                    Benachrichtigungen erlauben
                  </button>
                )}
                <p className="tiny">
                  Leise und ohne Ton. Ein Tipp öffnet diesen Bereich. Gelernt? Dann bleibt die heutige Erinnerung aus.
                </p>
              </>
            ) : (
              <p className="note">
                Tägliche Erinnerungen gibt es in der Android-App. Im Browser bleibt dieser Bereich zum Üben offen.
              </p>
            )}
          </section>

          {isNativePlatform() && voiceOk === false && (
            <section className="card">
              <span className="label">Vietnamesische Stimme fehlt</span>
              <p className="note">
                Die Texte bleiben lesbar, aber zum Hören braucht Android eine vietnamesische Stimme.
              </p>
              <p className="tiny">
                Android-Einstellungen → System → Sprachen &amp; Eingabe → Text-to-Speech → Google → Stimmen installieren
                → Vietnamesisch. Danach die App neu öffnen.
              </p>
            </section>
          )}

          <section className="card">
            <span className="label">Wie das hier funktioniert</span>
            <p className="note">
              Jedes Wort wandert durch fünf Boxen. Richtig heißt: später wieder, falsch heißt: morgen wieder. Nach
              etwa fünf Minuten ist der Tag fertig.
            </p>
            <p className="tiny">
              Die Inhalte sind noch nicht von einem Muttersprachler geprüft. Tonzeichen und Nord/Süd-Unterschiede
              bitte mit Vorsicht lernen.
            </p>
            <p className="tiny">
              Nachsprechen wird nur verglichen, wenn die Spracherkennung verfügbar ist. Sie ist ein Anhaltspunkt, kein
              Urteil. Drei Versuche sind erlaubt; ohne Mikrofon führt „Ohne Mikrofon weiter“ die Karte weiter.
            </p>
          </section>

          <section className="card">
            <span className="label">Einstellungen</span>
            <Range
              label="Neue Wörter pro Tag"
              value={settings.learnNewPerDay}
              min={3}
              max={10}
              step={1}
              suffix="Wörter"
              onChange={(learnNewPerDay) => updateSettings({ learnNewPerDay })}
            />
            <Range
              label="Sprechtempo"
              value={settings.learnTtsRate}
              min={0.6}
              max={1}
              step={0.05}
              suffix="×"
              onChange={(learnTtsRate) => updateSettings({ learnTtsRate: Math.round(learnTtsRate * 100) / 100 })}
            />
            <p className="tiny">0,8 ist ruhig und deutlich. „Langsam“ auf jeder Karte geht noch etwas darunter.</p>
            <button className="btn ghost" onClick={onOpenSettings}>
              Alle Einstellungen
            </button>
          </section>

          <section className="card">
            <span className="label">Fortschritt</span>
            <p className="tiny">
              {Object.values(state.learn.items).filter((item) => item.seen).length} von {VI_ITEMS.length} Wörtern
              gesehen.
            </p>
            <DangerAction
              label="Lernfortschritt zurücksetzen"
              question="Willst du wirklich alle Lernboxen und die Serie löschen? Am Konto ändert das nichts."
              confirm="Ja, Fortschritt löschen"
              onConfirm={() => resetLearnProgress()}
            />
          </section>

          <section className="card quiet">
            <span className="label">Auf dem Sperrbild</span>
            <p className="tiny">
              Bei „Langeweile“ kannst du drei fällige vietnamesische Wörter statt der freien Vokabeln sehen. Die
              Gutschrift bleibt die bestehende Alternative (aktuell {settings.altBonus} Min).
            </p>
          </section>
        </>
      )}
    </div>
  );
}
